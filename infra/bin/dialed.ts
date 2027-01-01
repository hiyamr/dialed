import { App, CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib'
import * as acm from 'aws-cdk-lib/aws-certificatemanager'
import * as cognito from 'aws-cdk-lib/aws-cognito'
import * as iam from 'aws-cdk-lib/aws-iam'
import type { Construct } from 'constructs'
import { AppStack } from '../lib/app-stack'
import { DataStack } from '../lib/data-stack'
import { REGIONS } from '../lib/regions'

const app = new App()
// Pass settings with -c key=value.
const ctx = (key: string): string | undefined => app.node.tryGetContext(key) || undefined
const account = process.env.CDK_DEFAULT_ACCOUNT
// Follows `aws configure set region` or AWS_REGION.
const region = process.env.CDK_DEFAULT_REGION ?? 'us-east-1'
const regional = REGIONS[region]
if (!regional) throw new Error(`Dialed doesn't support ${region} yet. Pick one of: ${Object.keys(REGIONS).join(', ')}`)
const env = { account, region }

const data = new DataStack(app, 'DialedData', { env })

// Shots belong to user ids, so the accounts are kept along with the data.
class IdentityStack extends Stack {
  readonly userPool: cognito.UserPool
  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, { ...props, terminationProtection: true })
    this.userPool = new cognito.UserPool(this, 'Users', {
      selfSignUpEnabled: false, // invite only
      signInAliases: { email: true },
      featurePlan: cognito.FeaturePlan.ESSENTIALS,
      mfa: cognito.Mfa.OPTIONAL,
      mfaSecondFactor: { otp: true, sms: false },
      passwordPolicy: { minLength: 12, tempPasswordValidity: Duration.days(3) },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: RemovalPolicy.RETAIN,
    })
  }
}
const identity = new IdentityStack(app, 'DialedIdentity', { env })

new AppStack(app, 'DialedApp', {
  env,
  table: data.table,
  bucket: data.bucket,
  userPool: identity.userPool,
  domainName: ctx('domainName'),
  certificateArn: ctx('certificateArn'),
  alertEmail: ctx('alertEmail'),
  budgetUsd: Number(ctx('budgetUsd') ?? 3),
  aiEnabled: ctx('aiEnabled') === 'true',
  bedrockModelId: ctx('bedrockModelId') ?? regional.model,
  otelLayerArn: ctx('otelLayerArn') === 'off' ? undefined : (ctx('otelLayerArn') ?? `arn:aws:lambda:${region}:615299751070:layer:AWSOpenTelemetryDistroJs:18`),
  sklearnAccount: regional.sklearnAccount,
  sklearnImageTag: ctx('sklearnImageTag') ?? '1.9-0-cpu-py3',
})

// CloudFront only takes certificates from us-east-1. This waits until you add the DNS record.
const domainName = ctx('domainName')
if (domainName && !ctx('certificateArn')) {
  const cert = new Stack(app, 'DialedCert', { env: { account, region: 'us-east-1' } })
  const certificate = new acm.Certificate(cert, 'Cert', { domainName, validation: acm.CertificateValidation.fromDns() })
  new CfnOutput(cert, 'CertificateArn', { value: certificate.certificateArn, description: 'Pass back as -c certificateArn=...' })
}

// Lets one GitHub repository deploy without storing AWS keys.
const repo = ctx('githubRepo') // owner/name
if (repo) {
  const ci = new Stack(app, 'DialedGithubOidc', { env })
  const existing = ctx('githubOidcProviderArn')
  const provider = existing
    ? iam.OpenIdConnectProvider.fromOpenIdConnectProviderArn(ci, 'GitHub', existing)
    : new iam.OpenIdConnectProvider(ci, 'GitHub', { url: 'https://token.actions.githubusercontent.com', clientIds: ['sts.amazonaws.com'] })
  const role = new iam.Role(ci, 'DeployRole', {
    // Only this repository's "production" environment can use it.
    assumedBy: new iam.WebIdentityPrincipal(provider.openIdConnectProviderArn, {
      StringEquals: { 'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com', 'token.actions.githubusercontent.com:sub': `repo:${repo}:environment:production` },
    }),
    maxSessionDuration: Duration.hours(1),
  })
  // All it can do is use the CDK's own roles.
  role.addToPolicy(new iam.PolicyStatement({ actions: ['sts:AssumeRole'], resources: [`arn:aws:iam::${ci.account}:role/cdk-hnb659fds-*`] }))
  new CfnOutput(ci, 'DeployRoleArn', { value: role.roleArn, description: 'Set as the AWS_DEPLOY_ROLE_ARN repository variable' })
}
