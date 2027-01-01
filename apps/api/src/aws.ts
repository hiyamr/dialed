import { ConditionalCheckFailedException, DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, NoSuchKey, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, ScanCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb'
import { type Blobs, ConditionFailed, INDEX_ATTR, type Item, type Query, type Table } from './table'

const env = (name: string) => {
  const v = process.env[name]
  if (!v) throw new Error(`Missing environment variable ${name}`)
  return v
}
const failed = (e: unknown) => {
  if (e instanceof ConditionalCheckFailedException) throw new ConditionFailed()
  throw e
}

export class DynamoTable implements Table {
  private doc = DynamoDBDocumentClient.from(new DynamoDBClient(), { marshallOptions: { removeUndefinedValues: true } })
  constructor(private name = env('TABLE_NAME')) {}

  async get(pk: string, sk: string) {
    // A retry has to see its first attempt, so reads are consistent.
    return (await this.doc.send(new GetCommand({ TableName: this.name, Key: { pk, sk }, ConsistentRead: true }))).Item as Item | undefined
  }
  async put(item: Item, cond?: { absent?: boolean; version?: number }) {
    await this.doc
      .send(
        new PutCommand({
          TableName: this.name,
          Item: item,
          ConditionExpression: cond?.absent ? 'attribute_not_exists(pk)' : cond?.version !== undefined ? '#v = :v' : undefined,
          ExpressionAttributeNames: cond?.version !== undefined ? { '#v': 'version' } : undefined,
          ExpressionAttributeValues: cond?.version !== undefined ? { ':v': cond.version } : undefined,
        }),
      )
      .catch(failed)
  }
  async delete(pk: string, sk: string) {
    await this.doc.send(new DeleteCommand({ TableName: this.name, Key: { pk, sk } }))
  }
  async query({ pk, index, prefix, desc }: Query) {
    const items: Item[] = []
    let ExclusiveStartKey: Record<string, unknown> | undefined
    do {
      const page = await this.doc.send(
        new QueryCommand({
          TableName: this.name,
          IndexName: index,
          ConsistentRead: true,
          KeyConditionExpression: `pk = :pk${prefix ? ' AND begins_with(#k, :p)' : ''}`,
          ExpressionAttributeNames: prefix ? { '#k': index ? INDEX_ATTR[index] : 'sk' } : undefined,
          ExpressionAttributeValues: { ':pk': pk, ...(prefix ? { ':p': prefix } : {}) },
          ScanIndexForward: !desc,
          ExclusiveStartKey,
        }),
      )
      items.push(...((page.Items ?? []) as Item[]))
      ExclusiveStartKey = page.LastEvaluatedKey
    } while (ExclusiveStartKey)
    return items
  }
  async increment(pk: string, sk: string, max: number) {
    const out = await this.doc
      .send(
        new UpdateCommand({
          TableName: this.name,
          Key: { pk, sk },
          UpdateExpression: 'ADD n :one',
          ConditionExpression: 'attribute_not_exists(n) OR n < :max',
          ExpressionAttributeValues: { ':one': 1, ':max': max },
          ReturnValues: 'UPDATED_NEW',
        }),
      )
      .catch(failed)
    return out?.Attributes?.n as number
  }
  async scan(skPrefix: string) {
    const items: Item[] = []
    let ExclusiveStartKey: Record<string, unknown> | undefined
    do {
      const page = await this.doc.send(
        new ScanCommand({ TableName: this.name, FilterExpression: 'begins_with(sk, :p)', ExpressionAttributeValues: { ':p': skPrefix }, ExclusiveStartKey }),
      )
      items.push(...((page.Items ?? []) as Item[]))
      ExclusiveStartKey = page.LastEvaluatedKey
    } while (ExclusiveStartKey)
    return items
  }
}

export class S3Blobs implements Blobs {
  private s3 = new S3Client()
  constructor(private bucket = env('DATA_BUCKET')) {}
  async get(key: string) {
    try {
      return await (await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }))).Body?.transformToString()
    } catch (e) {
      if (e instanceof NoSuchKey) return undefined
      throw e
    }
  }
  async put(key: string, body: string, contentType = 'application/octet-stream') {
    await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }))
  }
  async delete(key: string) {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }))
  }
  async list(prefix: string) {
    const keys: string[] = []
    let ContinuationToken: string | undefined
    do {
      const page = await this.s3.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken }))
      keys.push(...(page.Contents ?? []).flatMap((o) => (o.Key ? [o.Key] : [])))
      ContinuationToken = page.NextContinuationToken
    } while (ContinuationToken)
    return keys
  }
}
