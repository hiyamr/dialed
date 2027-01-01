import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Aws, CfnOutput, Duration, RemovalPolicy, Size, Stack, type StackProps, Tags } from 'aws-cdk-lib'
import * as apigw from 'aws-cdk-lib/aws-apigatewayv2'
import { HttpJwtAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers'
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations'
import * as athena from 'aws-cdk-lib/aws-athena'
import * as budgets from 'aws-cdk-lib/aws-budgets'
import * as acm from 'aws-cdk-lib/aws-certificatemanager'
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront'
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins'
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch'
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions'
import * as cognito from 'aws-cdk-lib/aws-cognito'
import type * as dynamodb from 'aws-cdk-lib/aws-dynamodb'
import * as ec2 from 'aws-cdk-lib/aws-ec2'
import * as ecr from 'aws-cdk-lib/aws-ecr'
import * as glue from 'aws-cdk-lib/aws-glue'
import * as iam from 'aws-cdk-lib/aws-iam'
import * as lambda from 'aws-cdk-lib/aws-lambda'
import { DynamoEventSource, SqsDlq, SqsEventSource } from 'aws-cdk-lib/aws-lambda-event-sources'
import { NodejsFunction, type NodejsFunctionProps, OutputFormat } from 'aws-cdk-lib/aws-lambda-nodejs'
import * as logs from 'aws-cdk-lib/aws-logs'
import * as s3 from 'aws-cdk-lib/aws-s3'
import { Asset } from 'aws-cdk-lib/aws-s3-assets'
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment'
import * as scheduler from 'aws-cdk-lib/aws-scheduler'
import { LambdaInvoke as InvokeOnSchedule } from 'aws-cdk-lib/aws-scheduler-targets'
import * as sns from 'aws-cdk-lib/aws-sns'
import { EmailSubscription } from 'aws-cdk-lib/aws-sns-subscriptions'
import * as sqs from 'aws-cdk-lib/aws-sqs'
import * as ssm from 'aws-cdk-lib/aws-ssm'
import * as sfn from 'aws-cdk-lib/aws-stepfunctions'
import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks'
import type { Construct } from 'constructs'

const ROOT = join(import.meta.dirname, '../..')
const MIN_TRAINING_SHOTS = 20 // same as ml/dialed_train/train.py

export type AppProps = StackProps & {
  table: dynamodb.ITable
  bucket: s3.IBucket
  userPool: cognito.IUserPool
  // Needs certificateArn too.
  domainName?: string
  certificateArn?: string
  alertEmail?: string
  budgetUsd: number
  aiEnabled: boolean
  bedrockModelId: string
  otelLayerArn?: string
  sklearnAccount: string
  sklearnImageTag: string
}

// The built-in S3Location would let the training role read every bucket in the account. This grants nothing.
class DatasetLocation extends tasks.S3Location {
  bind() {
    return { uri: sfn.JsonPath.stringAt('$.datasetUri') }
  }
}

export class AppStack extends Stack {
  constructor(scope: Construct, id: string, props: AppProps) {
    super(scope, id, props)
    const { table, bucket, userPool } = props
    Tags.of(this).add('project', 'dialed')

    const alerts = new sns.Topic(this, 'Alerts', { enforceSSL: true })
    if (props.alertEmail) alerts.addSubscription(new EmailSubscription(props.alertEmail))
    const alarm = (name: string, metric: cloudwatch.IMetric, description: string) =>
      new cloudwatch.Alarm(this, name, {
        metric,
        threshold: 1,
        evaluationPeriods: 1,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
        alarmDescription: description,
      }).addAlarmAction(new SnsAction(alerts))

    const site = new s3.Bucket(this, 'Site', { blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL, enforceSSL: true, removalPolicy: RemovalPolicy.DESTROY, autoDeleteObjects: true })
    const custom =
      props.domainName && props.certificateArn
        ? {
            domainNames: [props.domainName],
            certificate: acm.Certificate.fromCertificateArn(this, 'Cert', props.certificateArn),
            minimumProtocolVersion: cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
          }
        : {}
    const cdn = new cloudfront.Distribution(this, 'Cdn', {
      ...custom,
      comment: 'Dialed web app',
      defaultRootObject: 'index.html',
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(site),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        responseHeadersPolicy: cloudfront.ResponseHeadersPolicy.SECURITY_HEADERS,
        // Pages have no file behind them, so send them to index.html. Missing assets still return an error.
        functionAssociations: [
          {
            eventType: cloudfront.FunctionEventType.VIEWER_REQUEST,
            function: new cloudfront.Function(this, 'SpaRoutes', {
              runtime: cloudfront.FunctionRuntime.JS_2_0,
              code: cloudfront.FunctionCode.fromInline("function handler(e){var r=e.request;if(!r.uri.includes('.'))r.uri='/index.html';return r}"),
            }),
          },
        ],
      },
    })
    const origins_ = [`https://${cdn.distributionDomainName}`, ...(custom.domainNames ?? []).map((d) => `https://${d}`)]

    const domain = new cognito.UserPoolDomain(this, 'AuthDomain', { userPool, cognitoDomain: { domainPrefix: `dialed-${Aws.ACCOUNT_ID}` } })
    const client = new cognito.UserPoolClient(this, 'WebClient', {
      userPool,
      generateSecret: false,
      authFlows: {},
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL],
        callbackUrls: origins_.map((o) => `${o}/`),
        logoutUrls: origins_.map((o) => `${o}/`),
      },
      supportedIdentityProviders: [cognito.UserPoolClientIdentityProvider.COGNITO],
      preventUserExistenceErrors: true,
      enableTokenRevocation: true,
      accessTokenValidity: Duration.hours(1),
      idTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(30),
    })

    const fn = (name: string, entry: string, handler: string, extra: Partial<NodejsFunctionProps> = {}) =>
      new NodejsFunction(this, name, {
        entry: join(ROOT, 'apps/api/src/lambda', entry),
        handler,
        runtime: lambda.Runtime.NODEJS_24_X,
        architecture: lambda.Architecture.ARM_64,
        memorySize: 256,
        timeout: Duration.seconds(10),
        projectRoot: ROOT,
        depsLockFilePath: join(ROOT, 'pnpm-lock.yaml'),
        // Bundle the AWS SDK, so the version that was tested is the one that runs.
        bundling: { format: OutputFormat.ESM, target: 'node24', minify: true, mainFields: ['module', 'main'], externalModules: [] },
        logGroup: new logs.LogGroup(this, `${name}Logs`, { retention: logs.RetentionDays.TWO_WEEKS, removalPolicy: RemovalPolicy.DESTROY }),
        ...extra,
        environment: { TABLE_NAME: table.tableName, DATA_BUCKET: bucket.bucketName, ...extra.environment },
      })

    // A queue, so a slow export never blocks the app.
    const exportDlq = new sqs.Queue(this, 'ExportDlq', { enforceSSL: true, retentionPeriod: Duration.days(14) })
    const exportQueue = new sqs.Queue(this, 'ExportQueue', {
      enforceSSL: true,
      visibilityTimeout: Duration.seconds(180),
      deadLetterQueue: { queue: exportDlq, maxReceiveCount: 3 },
    })
    const streamDlq = new sqs.Queue(this, 'StreamDlq', { enforceSSL: true, retentionPeriod: Duration.days(14) })

    const httpFn = fn('Http', 'http.ts', 'handler', { environment: { EXPORT_QUEUE_URL: exportQueue.queueUrl } })
    table.grantReadWriteData(httpFn)
    bucket.grantRead(httpFn, 'exports/*')
    bucket.grantRead(httpFn, 'models/*')
    bucket.grantRead(httpFn, 'shared/*')
    exportQueue.grantSendMessages(httpFn)

    const aiPath = '/dialed/ai'
    const assistantFn = fn('Assistant', 'assistant.ts', 'handler', {
      timeout: Duration.seconds(25),
      environment: { BEDROCK_MODEL_ID: props.bedrockModelId, AI_PARAMETER_PATH: aiPath },
    })
    table.grantReadWriteData(assistantFn)
    // Allow only this model. Ids like eu.* or global.* also need the models behind them.
    const profile = /^(eu|us|ca|apac|global)\.(.+)$/.exec(props.bedrockModelId)
    assistantFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['bedrock:InvokeModel'],
        resources: profile
          ? [`arn:aws:bedrock:${this.region}:${this.account}:inference-profile/${props.bedrockModelId}`, `arn:aws:bedrock:*::foundation-model/${profile[2]}`]
          : [`arn:aws:bedrock:${this.region}::foundation-model/${props.bedrockModelId}`],
      }),
    )
    assistantFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParametersByPath'],
        resources: [`arn:aws:ssm:${this.region}:${this.account}:parameter${aiPath}`, `arn:aws:ssm:${this.region}:${this.account}:parameter${aiPath}/*`],
      }),
    )
    // Change these in Parameter Store to turn the AI off or lower its limits. No deploy needed.
    for (const [name, value] of [
      ['enabled', String(props.aiEnabled)],
      ['user-monthly-limit', '30'],
      ['global-monthly-limit', '120'],
    ] as const)
      new ssm.StringParameter(this, `Ai-${name}`, { parameterName: `${aiPath}/${name}`, stringValue: value })
    if (props.otelLayerArn) {
      // Trace one AI request in ten.
      assistantFn.addLayers(lambda.LayerVersion.fromLayerVersionArn(this, 'Otel', props.otelLayerArn))
      for (const [k, v] of Object.entries({
        AWS_LAMBDA_EXEC_WRAPPER: '/opt/otel-instrument',
        OTEL_TRACES_SAMPLER: 'traceidratio',
        OTEL_TRACES_SAMPLER_ARG: '0.1',
        OTEL_AWS_APPLICATION_SIGNALS_ENABLED: 'false',
      }))
        assistantFn.addEnvironment(k, v)
      assistantFn.role?.addManagedPolicy(iam.ManagedPolicy.fromAwsManagedPolicyName('CloudWatchLambdaApplicationSignalsExecutionRolePolicy'))
    }

    const exportFn = fn('ExportWorker', 'workers.ts', 'exportWorker', { timeout: Duration.seconds(30) })
    table.grantReadWriteData(exportFn)
    bucket.grantPut(exportFn, 'exports/*')
    exportFn.addEventSource(new SqsEventSource(exportQueue, { batchSize: 5, reportBatchItemFailures: true }))

    const analyticsFn = fn('Analytics', 'workers.ts', 'analytics')
    table.grantReadWriteData(analyticsFn)
    analyticsFn.addEventSource(
      new DynamoEventSource(table, {
        startingPosition: lambda.StartingPosition.LATEST,
        batchSize: 25,
        retryAttempts: 5,
        bisectBatchOnError: true,
        reportBatchItemFailures: true,
        onFailure: new SqsDlq(streamDlq),
        filters: [lambda.FilterCriteria.filter({ dynamodb: { Keys: { sk: { S: lambda.FilterRule.beginsWith('SHOT#') } } } })],
      }),
    )

    const datasetFn = fn('Dataset', 'workers.ts', 'dataset', { timeout: Duration.seconds(60), memorySize: 512 })
    table.grantReadData(datasetFn)
    bucket.grantReadWrite(datasetFn, 'datasets/*')
    bucket.grantDelete(datasetFn, 'datasets/*')
    new scheduler.Schedule(this, 'NightlyDataset', {
      schedule: scheduler.ScheduleExpression.cron({ minute: '15', hour: '3' }),
      target: new InvokeOnSchedule(datasetFn, { retryAttempts: 2, maxEventAge: Duration.hours(1) }),
      description: 'Rebuild the private shots dataset',
    })

    const acceptFn = fn('AcceptModel', 'workers.ts', 'accept')
    bucket.grantRead(acceptFn, 'models/*')
    bucket.grantPut(acceptFn, 'models/*')

    const api = new apigw.HttpApi(this, 'Api', {
      createDefaultStage: false,
      defaultAuthorizer: new HttpJwtAuthorizer('Jwt', `https://cognito-idp.${this.region}.amazonaws.com/${userPool.userPoolId}`, { jwtAudience: [client.userPoolClientId] }),
      corsPreflight: {
        allowOrigins: origins_,
        allowMethods: [apigw.CorsHttpMethod.GET, apigw.CorsHttpMethod.PUT, apigw.CorsHttpMethod.POST, apigw.CorsHttpMethod.DELETE],
        allowHeaders: ['authorization', 'content-type'],
        exposeHeaders: ['content-disposition'],
        maxAge: Duration.days(1),
      },
    })
    const accessLogs = new logs.LogGroup(this, 'ApiAccessLogs', { retention: logs.RetentionDays.TWO_WEEKS, removalPolicy: RemovalPolicy.DESTROY })
    new apigw.HttpStage(this, 'Stage', {
      httpApi: api,
      stageName: '$default',
      autoDeploy: true,
      throttle: { rateLimit: 10, burstLimit: 20 }, // plenty for one person, and it caps abuse
      accessLogSettings: { destination: new apigw.LogGroupLogDestination(accessLogs) },
    })
    const methods = [apigw.HttpMethod.GET, apigw.HttpMethod.PUT, apigw.HttpMethod.POST, apigw.HttpMethod.DELETE]
    api.addRoutes({ path: '/api/{proxy+}', methods, integration: new HttpLambdaIntegration('HttpInt', httpFn) })
    api.addRoutes({ path: '/api/assistant', methods: [apigw.HttpMethod.POST], integration: new HttpLambdaIntegration('AssistantInt', assistantFn) })

    const db = new glue.CfnDatabase(this, 'GlueDb', { catalogId: this.account, databaseInput: { name: 'dialed' } })
    const col = (name: string, type = 'string') => ({ name, type })
    const shots = new glue.CfnTable(this, 'ShotsTable', {
      catalogId: this.account,
      databaseName: 'dialed',
      tableInput: {
        name: 'shots',
        tableType: 'EXTERNAL_TABLE',
        partitionKeys: [col('user')],
        // Every query has to name one user.
        parameters: {
          classification: 'json',
          'projection.enabled': 'true',
          'projection.user.type': 'injected',
          'storage.location.template': `s3://${bucket.bucketName}/datasets/shots/user=\${user}/`,
        },
        storageDescriptor: {
          location: `s3://${bucket.bucketName}/datasets/shots/`,
          inputFormat: 'org.apache.hadoop.mapred.TextInputFormat',
          outputFormat: 'org.apache.hadoop.hive.ql.io.HiveIgnoreKeyTextOutputFormat',
          serdeInfo: { serializationLibrary: 'org.openx.data.jsonserde.JsonSerDe' },
          columns: [
            ...['shot_id', 'brewed_at', 'bean_id', 'bean_name', 'roaster', 'roast_date', 'setup_id', 'grinder', 'machine', 'grind', 'finer'].map((c) => col(c)),
            ...['dose_g', 'target_yield_g', 'yield_g', 'seconds'].map((c) => col(c, 'double')),
            col('rating', 'int'),
            col('taste'),
            col('tds_pct', 'double'),
            col('drink_style'),
          ],
        },
      },
    })
    shots.node.addDependency(db)
    const workgroup = new athena.CfnWorkGroup(this, 'Athena', {
      name: 'dialed',
      recursiveDeleteOption: true,
      workGroupConfiguration: {
        enforceWorkGroupConfiguration: true,
        bytesScannedCutoffPerQuery: 100 * 1024 * 1024,
        publishCloudWatchMetricsEnabled: false,
        resultConfiguration: { outputLocation: `s3://${bucket.bucketName}/athena-results/` },
      },
    })
    const query = new athena.CfnNamedQuery(this, 'BestGrindQuery', {
      name: 'Best grind per bag',
      description: 'Which grind setting gave the best-liked shots for each bag, and how long they ran',
      database: 'dialed',
      workGroup: workgroup.name,
      queryString: readFileSync(join(ROOT, 'infra/athena/best_grind_per_bean.sql'), 'utf8'),
    })
    query.node.addDependency(workgroup)

    const code = new Asset(this, 'TrainCode', { path: join(ROOT, 'infra/dist/sourcedir.tar.gz') })
    const trainRole = new iam.Role(this, 'TrainRole', { assumedBy: new iam.ServicePrincipal('sagemaker.amazonaws.com') })
    bucket.grantRead(trainRole, 'datasets/*')
    bucket.grantPut(trainRole, 'models/*')
    code.grantRead(trainRole)
    trainRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ['logs:CreateLogGroup', 'logs:CreateLogStream', 'logs:PutLogEvents'],
        resources: [`arn:aws:logs:${this.region}:${this.account}:log-group:/aws/sagemaker/TrainingJobs*`],
      }),
    )

    const run = sfn.JsonPath.stringAt('$$.Execution.Name')
    const user = sfn.JsonPath.stringAt('$.user')
    const snapshot = new tasks.LambdaInvoke(this, 'Snapshot dataset', {
      lambdaFunction: datasetFn,
      payload: sfn.TaskInput.fromObject({ user }),
      resultSelector: { 'count.$': '$.Payload.count' },
      resultPath: '$.dataset',
    })
    const locate = new sfn.Pass(this, 'Locate dataset', {
      parameters: { 'user.$': '$.user', datasetUri: sfn.JsonPath.format(`s3://${bucket.bucketName}/datasets/shots/user={}/`, user) },
    })
    const train = new tasks.SageMakerCreateTrainingJob(this, 'Train and evaluate', {
      integrationPattern: sfn.IntegrationPattern.RUN_JOB,
      trainingJobName: sfn.JsonPath.format('dialed-{}', run),
      role: trainRole,
      algorithmSpecification: {
        trainingImage: tasks.DockerImage.fromEcrRepository(
          ecr.Repository.fromRepositoryAttributes(this, 'SklearnRepo', {
            repositoryName: 'sagemaker-scikit-learn',
            repositoryArn: `arn:aws:ecr:${this.region}:${props.sklearnAccount}:repository/sagemaker-scikit-learn`,
          }),
          props.sklearnImageTag,
        ),
        trainingInputMode: tasks.InputMode.FILE,
      },
      hyperparameters: {
        sagemaker_program: 'train.py',
        sagemaker_submit_directory: code.s3ObjectUrl,
        sagemaker_region: this.region,
        'run-id': run,
        's3-out': sfn.JsonPath.format(`s3://${bucket.bucketName}/models/{}/runs/{}`, user, run),
      },
      inputDataConfig: [{ channelName: 'train', dataSource: { s3DataSource: { s3Location: new DatasetLocation() } } }],
      outputDataConfig: { s3OutputLocation: tasks.S3Location.fromBucket(bucket, 'models/_sagemaker') },
      resourceConfig: { instanceCount: 1, instanceType: ec2.InstanceType.of(ec2.InstanceClass.M5, ec2.InstanceSize.LARGE), volumeSize: Size.gibibytes(5) },
      stoppingCondition: { maxRuntime: Duration.minutes(10) }, // caps the cost of one run
      resultPath: sfn.JsonPath.DISCARD,
    })
    const decide = new tasks.LambdaInvoke(this, 'Compare with baseline', {
      lambdaFunction: acceptFn,
      payload: sfn.TaskInput.fromObject({ user, runId: run }),
      resultSelector: { 'accepted.$': '$.Payload.accepted', 'reason.$': '$.Payload.reason' },
      resultPath: '$.decision',
    })
    const failed = new tasks.SnsPublish(this, 'Report failure', { topic: alerts, subject: 'Dialed training failed', message: sfn.TaskInput.fromJsonPathAt('$') }).next(
      new sfn.Fail(this, 'Training failed'),
    )
    train.addCatch(failed, { resultPath: '$.error' })
    const machine = new sfn.StateMachine(this, 'Training', {
      timeout: Duration.minutes(30),
      logs: { destination: new logs.LogGroup(this, 'TrainingLogs', { retention: logs.RetentionDays.TWO_WEEKS, removalPolicy: RemovalPolicy.DESTROY }), level: sfn.LogLevel.ERROR },
      definitionBody: sfn.DefinitionBody.fromChainable(
        snapshot.next(
          new sfn.Choice(this, 'Enough history?')
            .when(
              sfn.Condition.numberLessThan('$.dataset.count', MIN_TRAINING_SHOTS),
              new sfn.Succeed(this, 'Insufficient history', { comment: 'No job started; the baseline stays active' }),
            )
            .otherwise(
              locate
                .next(train)
                .next(decide)
                .next(
                  new sfn.Choice(this, 'Candidate better?')
                    .when(sfn.Condition.booleanEquals('$.decision.accepted', true), new sfn.Succeed(this, 'Model accepted'))
                    .otherwise(new sfn.Succeed(this, 'Baseline kept')),
                ),
            ),
        ),
      ),
    })

    alarm('HttpErrors', httpFn.metricErrors({ period: Duration.minutes(5) }), 'The API function is throwing: journal sync is failing')
    alarm('AssistantErrors', assistantFn.metricErrors({ period: Duration.minutes(5) }), 'The assistant function is throwing (provider failures are handled and do not count)')
    alarm('Api5xx', api.metricServerError({ period: Duration.minutes(5), statistic: 'Sum' }), 'API Gateway is returning 5xx')
    alarm('ExportsDeadLettered', exportDlq.metricApproximateNumberOfMessagesVisible({ period: Duration.minutes(5) }), 'An export failed three times; inspect the export DLQ')
    alarm(
      'AnalyticsDeadLettered',
      streamDlq.metricApproximateNumberOfMessagesVisible({ period: Duration.minutes(5) }),
      'A shot change could not be applied to analytics; inspect the stream DLQ',
    )
    alarm('DatasetErrors', datasetFn.metricErrors({ period: Duration.hours(1) }), 'The nightly dataset snapshot failed')
    alarm('TrainingFailed', machine.metricFailed({ period: Duration.minutes(5) }), 'A training workflow execution failed')

    // This only sends an email. It doesn't stop the spending.
    alerts.addToResourcePolicy(new iam.PolicyStatement({ actions: ['sns:Publish'], principals: [new iam.ServicePrincipal('budgets.amazonaws.com')], resources: [alerts.topicArn] }))
    const subscribers = [{ subscriptionType: 'SNS', address: alerts.topicArn }, ...(props.alertEmail ? [{ subscriptionType: 'EMAIL', address: props.alertEmail }] : [])]
    new budgets.CfnBudget(this, 'Budget', {
      budget: { budgetName: 'dialed-monthly', budgetType: 'COST', timeUnit: 'MONTHLY', budgetLimit: { amount: props.budgetUsd, unit: 'USD' } },
      notificationsWithSubscribers: [
        { notification: { notificationType: 'ACTUAL', comparisonOperator: 'GREATER_THAN', threshold: 80, thresholdType: 'PERCENTAGE' }, subscribers },
        { notification: { notificationType: 'FORECASTED', comparisonOperator: 'GREATER_THAN', threshold: 100, thresholdType: 'PERCENTAGE' }, subscribers },
      ],
    })

    const dist = s3deploy.Source.asset(join(ROOT, 'apps/web/dist'))
    const shell = ['index.html', 'sw.js', 'manifest.webmanifest', 'registerSW.js']
    const assets = new s3deploy.BucketDeployment(this, 'DeployAssets', {
      sources: [dist],
      destinationBucket: site,
      exclude: shell,
      prune: false,
      cacheControl: [s3deploy.CacheControl.fromString('public,max-age=31536000,immutable')],
    })
    new s3deploy.BucketDeployment(this, 'DeployShell', {
      sources: [
        dist,
        s3deploy.Source.jsonData('config.json', {
          apiUrl: api.apiEndpoint,
          cognitoDomain: `${domain.domainName}.auth.${this.region}.amazoncognito.com`,
          clientId: client.userPoolClientId,
        }),
      ],
      destinationBucket: site,
      exclude: ['*'],
      include: [...shell, 'config.json'],
      prune: false,
      cacheControl: [s3deploy.CacheControl.fromString('no-cache')],
      distribution: cdn,
      distributionPaths: ['/index.html', '/sw.js', '/config.json', '/manifest.webmanifest'],
    }).node.addDependency(assets)

    new CfnOutput(this, 'WebUrl', { value: origins_.at(-1) as string })
    new CfnOutput(this, 'CloudFrontHostname', { value: cdn.distributionDomainName, description: 'Always works. For a custom domain, point a CNAME at this from your DNS provider' })
    new CfnOutput(this, 'ApiUrl', { value: api.apiEndpoint })
    new CfnOutput(this, 'UserPoolId', { value: userPool.userPoolId })
    new CfnOutput(this, 'TrainingStateMachineArn', { value: machine.stateMachineArn })
    new CfnOutput(this, 'DataBucket', { value: bucket.bucketName })
  }
}
