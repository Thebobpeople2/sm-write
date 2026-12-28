// Who is on a show and what their roles let them do.
import { EVERYTHING, LOOK, NOTHING, merge, readCan } from '../public/js/access.js';
import { newId } from './auth.js';

export const BASIC = { editor: ['Editor', EVERYTHING], viewer: ['Viewer', LOOK] };
export const canOf = (r) => readCan(r.can || BASIC[r.access]?.[1] || LOOK);
/** Old versions of the site know only these two words. */
export const accessWord = (can) => (Object.values(can).some((n) => n > 1) || can.settings ? 'editor' : 'viewer');

const read = async (q, where, params) => (await q(`select m.show_id, m.user_id, m.role, coalesce(json_agg(json_build_object('id', r.id, 'name', r.name, 'can', r.can, 'access', r.access) order by r.name) filter (where r.id is not null), '[]') roles
  from members m left join member_roles mr on mr.show_id=m.show_id and mr.user_id=m.user_id left join show_roles r on r.id=mr.role_id where ${where} group by m.show_id, m.user_id, m.role`, params))
  .map((m) => ({ showId: m.show_id, id: m.user_id, owner: m.role === 'owner', roles: m.roles.map((r) => r.id), names: m.roles.map((r) => r.name), can: m.role === 'owner' ? EVERYTHING : m.roles.length ? merge(m.roles.map(canOf)) : NOTHING }));
export const everyone = (q, showId) => read(q, 'm.show_id=$1', [showId]);
export const showsOf = (q, uid) => read(q, 'm.user_id=$1', [uid]);
export const onShow = async (q, showId, uid) => (await read(q, 'm.show_id=$1 and m.user_id=$2', [showId, uid]))[0];

/** The show's own Editor or Viewer role, made the first time it is needed. */
export async function basicRole(q, showId, kind) {
  const [name, can] = BASIC[kind], have = (await q('select * from show_roles where show_id=$1', [showId])), alike = (r) => JSON.stringify(canOf(r)) === JSON.stringify(can);
  const found = have.find((r) => r.name.toLowerCase() === name.toLowerCase() && alike(r)); if (found) return found.id;
  const id = newId(), taken = have.some((r) => r.name.toLowerCase() === name.toLowerCase());
  await q('insert into show_roles (id,show_id,name,access,can) values ($1,$2,$3,$4,$5::text::jsonb)', [id, showId, taken ? (kind === 'editor' ? 'Changes everything' : 'Sees everything') : name, kind, JSON.stringify(can)]);
  return id;
}

/** Once: before roles decided what people see, everyone on a show saw all of it. They keep that, as a role an owner can change or take away. */
export async function giveBasicRoles(db) {
  await db.tx(async (q) => {
    for (const [kind, [, can]] of Object.entries(BASIC)) for (const t of ['show_roles', 'role_templates']) await q(`update ${t} set can=$1::text::jsonb where can is null and access=$2`, [JSON.stringify(can), kind]);
    if (!(await q("insert into site_settings values ('roles-decide', 'yes') on conflict do nothing returning key")).length) return;
    for (const m of await q("select m.show_id, m.user_id, m.role, exists (select 1 from member_roles x where x.show_id=m.show_id and x.user_id=m.user_id) any_role, exists (select 1 from member_roles x join show_roles r on r.id=x.role_id where x.show_id=m.show_id and x.user_id=m.user_id and r.access='editor') edits from members m where m.role<>'owner'")) {
      if (m.role === 'editor' ? !m.edits : !m.any_role) await q('insert into member_roles values ($1,$2,$3) on conflict do nothing', [m.show_id, m.user_id, await basicRole(q, m.show_id, m.role === 'editor' ? 'editor' : 'viewer')]);
    }
    await q("update members set role='viewer' where role<>'owner'"); // from now on this only says who is an owner
  });
}
