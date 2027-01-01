import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs'
import { makeApi } from '../app'
import { DynamoTable, S3Blobs } from '../aws'

const sqs = new SQSClient()
export const handler = makeApi({
  table: new DynamoTable(),
  blobs: new S3Blobs(),
  enqueueExport: async (m) => void (await sqs.send(new SendMessageCommand({ QueueUrl: process.env.EXPORT_QUEUE_URL, MessageBody: JSON.stringify(m) }))),
})
