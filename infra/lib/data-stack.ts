import { Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib'
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb'
import * as s3 from 'aws-cdk-lib/aws-s3'
import type { Construct } from 'constructs'

// Kept apart from the app, so the app can be deleted without losing the journal.
export class DataStack extends Stack {
  readonly table: dynamodb.Table
  readonly bucket: s3.Bucket

  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, { ...props, terminationProtection: true })

    this.table = new dynamodb.Table(this, 'Table', {
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'sk', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      stream: dynamodb.StreamViewType.NEW_AND_OLD_IMAGES, // the old image shows when a shot moved to another bag
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      removalPolicy: RemovalPolicy.RETAIN,
    })
    this.table.addLocalSecondaryIndex({ indexName: 'byTime', sortKey: { name: 't', type: dynamodb.AttributeType.STRING } })
    this.table.addLocalSecondaryIndex({ indexName: 'byBean', sortKey: { name: 'b', type: dynamodb.AttributeType.STRING } })

    this.bucket = new s3.Bucket(this, 'Data', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      versioned: true, // keeps older models
      removalPolicy: RemovalPolicy.RETAIN,
      lifecycleRules: [
        { prefix: 'exports/', expiration: Duration.days(7) },
        { prefix: 'athena-results/', expiration: Duration.days(7) },
        { prefix: 'models/_sagemaker/', expiration: Duration.days(30) },
        { noncurrentVersionExpiration: Duration.days(90), abortIncompleteMultipartUploadAfter: Duration.days(1) },
      ],
    })
  }
}
