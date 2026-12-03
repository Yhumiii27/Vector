// Projection of Vector's tasks and approvals (contract norma/contrats/taches-v1.md § 1, `taches_publiees`): rewritten by
// src/server/tasks/projection.ts in each write transaction and by the job `tasks-projection`, read by the reference query
// vector.pub_taches (src/server/publications/definitions.ts). A recalculated publication, never read to decide anything.
import { sql } from 'drizzle-orm';
import { check, date, index, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { TASK_ACTIONS, TASK_STATES, TASK_TYPES } from '@/domain/tasks';
import { PG_FORMATS } from '@/domain/vocab';
import { vector } from './_schema';
import { inList, matches, notBlank } from './_common';

export const publishedTasks = vector.table('published_tasks', {
  taskId: text('task_id').notNull(),
  /** `person:<Clavis id>` (signed in through Clavis) or `user:<Vector account id>` (demonstration personas). */
  recipient: text('recipient').notNull(),
  /** Clavis person id (`oid`) of the recipient; the publication keeps only the rows that have one. */
  personId: uuid('person_id'),
  nature: text('nature').notNull(),
  type: text('type').notNull(),
  typeLabel: text('type_label').notNull(),
  typeLabelEn: text('type_label_en').notNull(),
  objectRef: text('object_ref').notNull(),
  title: text('title').notNull(),
  state: text('state').notNull(),
  result: text('result'),
  dueOn: date('due_on', { mode: 'string' }),
  priority: text('priority').notNull(),
  actions: text('actions').array().notNull(),
  projectCode: text('project_code'),
  link: text('link').notNull(),
  version: text('version').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
}, (t) => [
  primaryKey({ columns: [t.taskId, t.recipient] }),
  index('published_tasks_person_idx').on(t.personId),
  check('published_tasks_task_check', sql`${t.taskId} ~ '^(request|rfq|compliance|documents|incident|costs):[A-Z]+-[0-9]{4}-[0-9]{4}$'`),
  check('published_tasks_recipient_check', sql`${t.recipient} ~ '^(person|user):[0-9a-f-]{36}$' and (${t.personId} is null or ${t.recipient} = 'person:' || ${t.personId}::text or ${t.recipient} like 'user:%')`),
  check('published_tasks_nature_check', inList(t.nature, ['tache', 'approbation'])),
  check('published_tasks_type_check', inList(t.type, TASK_TYPES)),
  check('published_tasks_labels_check', sql`${notBlank(t.typeLabel)} and ${notBlank(t.typeLabelEn)} and ${notBlank(t.title)} and ${notBlank(t.objectRef)}`),
  check('published_tasks_state_check', inList(t.state, TASK_STATES)),
  check('published_tasks_result_check', sql`${t.result} is null or (${inList(t.result, ['approuvee', 'refusee'])} and ${t.nature} = 'approbation' and ${t.state} = 'faite')`),
  check('published_tasks_priority_check', inList(t.priority, ['normale', 'haute'])),
  check('published_tasks_actions_check', sql`cardinality(${t.actions}) > 0 and ${t.actions} <@ array[${sql.raw(TASK_ACTIONS.map((a) => `'${a}'`).join(', '))}]::text[]`),
  check('published_tasks_project_check', sql`${t.projectCode} is null or ${matches(t.projectCode, PG_FORMATS.projectCode)}`),
  check('published_tasks_link_check', sql`${t.link} ~ '^https?://[^[:space:]]+$'`),
  check('published_tasks_version_check', notBlank(t.version)),
  check('published_tasks_dates_check', sql`${t.updatedAt} >= ${t.createdAt}`),
]);
