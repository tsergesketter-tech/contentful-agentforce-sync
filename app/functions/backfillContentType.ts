/**
 * App Action: sync every published entry of a linked content type, for first-time linking, a
 * field-mapping change, or on demand from the Page. Same engine as the event handler.
 *
 * Contentful Functions fail at about 20 outbound requests per invocation (CMA calls included), so
 * each call syncs one page and returns `nextSkip`; the Page calls again until it's null.
 * Per call: linkage + entry page + locales + assets (4 CMA), 1–2 tokens, one Apex call per entry
 * when Knowledge is on, 1–3 Ingestion API calls, and at most one linkage write (2 CMA).
 *
 * Status: the first page clears a stale error, any page that fails writes `error`, and only the
 * last page writes `ready`, and only if no earlier page of this run failed.
 */
import type { AppActionRequest, FunctionEventContext, FunctionEventHandler, FunctionTypeEnum } from '@contentful/node-apps-toolkit';
import { missingSfParams, readSfParams } from './lib/sfAuth';
import { envOf, firstError, listPublishedEntries, loadLinkage, loadLocales, openSessions, syncEntries, updateLinkageFields } from './lib/sync';

// One Apex transaction (and one subrequest) per entry.
const KNOWLEDGE_PAGE = 5;

// Data 360 only: keep a page to ~200 rows (two Ingestion API pushes, one delete).
export function pageSize(syncKnowledge: boolean, localeCount: number): number {
  if (syncKnowledge) return KNOWLEDGE_PAGE;
  return Math.min(50, Math.max(10, Math.floor(200 / Math.max(1, localeCount))));
}

export const handler: FunctionEventHandler<FunctionTypeEnum.AppActionCall> = async (event: AppActionRequest, context: FunctionEventContext) => {
  const { linkageEntryId, skip: rawSkip } = (event.body ?? {}) as { linkageEntryId?: string; skip?: string | number };
  if (!linkageEntryId) return { ok: false, error: 'linkageEntryId is required' };
  const skip = Number(rawSkip ?? 0) || 0;

  const env = envOf(context);
  try {
    const linkage = await loadLinkage(env, linkageEntryId);
    const sf = readSfParams(context);
    const missing = missingSfParams(sf);
    if (missing) return { ok: false, error: missing };
    if (!linkage.isActive) return { ok: false, error: 'This linkage is inactive.' };

    const locales = await loadLocales(env);
    const limit = pageSize(linkage.syncKnowledge, locales.length);
    const { items, total } = await listPublishedEntries(env, linkage.contentTypeId, skip, limit);
    const sessions = await openSessions(sf, linkage);
    const results = await syncEntries(env, sf, linkage, { upserts: items, retireEntryIds: [] }, sessions, locales);
    const nextSkip = items.length === limit && skip + items.length < total ? skip + items.length : null;
    const err = firstError(results);

    // An error left by an earlier run would otherwise block `ready` on the last page.
    const priorError = skip > 0 && linkage.status === 'error';
    if (err) {
      await updateLinkageFields(env, linkageEntryId, { status: 'error', lastError: err.slice(0, 5000), lastSyncedAt: new Date().toISOString() });
    } else if (nextSkip === null && !priorError) {
      await updateLinkageFields(env, linkageEntryId, { status: 'ready', lastError: '', lastSyncedAt: new Date().toISOString() });
    } else if (skip === 0 && linkage.status === 'error') {
      await updateLinkageFields(env, linkageEntryId, { status: 'pending', lastError: '' });
    }
    return {
      ok: true,
      totalEntries: total,
      synced: items.length,
      nextSkip,
      rows: results.reduce((n, r) => n + r.locales.length, 0),
      knowledgeErrors: results.filter((r: any) => r.knowledge && r.knowledge.ok === false).map((r: any) => ({ entryId: r.entryId, error: r.knowledge.error ?? r.knowledge.errors })),
      dataCloudError: results.find((r) => r.dataCloud?.error)?.dataCloud?.error ?? null,
    };
  } catch (err) {
    const message = (err as Error).message;
    await updateLinkageFields(env, linkageEntryId, { status: 'error', lastError: message.slice(0, 5000) }).catch(() => undefined);
    return { ok: false, error: message };
  }
};
