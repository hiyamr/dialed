import { unmarshall } from '@aws-sdk/util-dynamodb'
import type { DynamoDBBatchResponse, DynamoDBStreamEvent, SQSBatchResponse, SQSEvent } from 'aws-lambda'
import { DynamoTable, S3Blobs } from '../aws'
import { acceptModel, exportDataset, recomputeAggregates, runExport } from '../jobs'
import type { Item } from '../table'

const table = new DynamoTable()
const blobs = new S3Blobs()
const image = (i?: object) => (i ? (unmarshall(i as never) as Item) : undefined)

// Only the failed records are retried.
export async function analytics(event: DynamoDBStreamEvent): Promise<DynamoDBBatchResponse> {
  const batchItemFailures: DynamoDBBatchResponse['batchItemFailures'] = []
  for (const r of event.Records)
    try {
      await recomputeAggregates(table, [{ old: image(r.dynamodb?.OldImage), new: image(r.dynamodb?.NewImage) }])
    } catch (e) {
      console.error('aggregate failed', r.eventID, e)
      batchItemFailures.push({ itemIdentifier: r.dynamodb?.SequenceNumber ?? '' })
      break // keep the order: retry from the first failure
    }
  return { batchItemFailures }
}

export async function exportWorker(event: SQSEvent): Promise<SQSBatchResponse> {
  const batchItemFailures: SQSBatchResponse['batchItemFailures'] = []
  for (const r of event.Records)
    try {
      await runExport(table, blobs, JSON.parse(r.body))
    } catch (e) {
      console.error('export failed', r.messageId, e)
      batchItemFailures.push({ itemIdentifier: r.messageId })
    }
  return { batchItemFailures }
}

export const dataset = (event: { user?: string }) => exportDataset(table, blobs, event.user)

export const accept = (event: { user: string; runId: string }) => acceptModel(blobs, event)
