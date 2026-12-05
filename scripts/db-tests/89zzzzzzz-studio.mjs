// Presentation studio (migration 11500): presentations, songs and live sessions are the school's staff's
// only. Students, parents and other schools see nothing; phones reach their camera only through the
// server; a camera or message cannot be tied to another school's session.
export default async function ({ q, as, check, U, T }) {
  console.log("\nPresentation studio: staff only, one school only");
  const SHOW = "e9100000-0000-0000-0000-000000000001", LIVE = "e9100000-0000-0000-0000-000000000002", CAM = "e9100000-0000-0000-0000-000000000003";
  const SONG = "e9100000-0000-0000-0000-000000000004", LIVE_B = "e9100000-0000-0000-0000-000000000005";

  // A teacher makes a presentation and a song with their own permissions.
  await as(U.teacherA, () => q(`insert into studio_shows (id, tenant_id, title, items) values ('${SHOW}', '${T.A}', 'Founders Day', '[{"id":"a1","type":"text","title":"Welcome","body":"Hi"}]')`));
  await as(U.teacherA, () => q(`insert into studio_songs (id, tenant_id, title, lyrics) values ('${SONG}', '${T.A}', 'School anthem', 'Line one')`));
  check("a teacher can save a presentation and a song", Number((await q(`select count(*) n from studio_shows where id = '${SHOW}'`))[0].n) === 1);
  await q(`insert into studio_live (id, tenant_id, show_id, title, code_hash, code_expires_at) values ('${LIVE}', '${T.A}', '${SHOW}', 'Founders Day', 'h1', now() + interval '1 hour')`);
  await q(`insert into studio_cameras (id, tenant_id, live_id, name, token_hash) values ('${CAM}', '${T.A}', '${LIVE}', 'Stage left', 't1')`);
  await q(`insert into studio_signals (tenant_id, live_id, camera_id, to_camera, kind, body) values ('${T.A}', '${LIVE}', '${CAM}', false, 'offer', '{"type":"offer","sdp":"v=0"}')`);

  const none = async (who, label, sql) => {
    const rows = await as(who, () => q(sql));
    check(label, Number(rows[0]?.n ?? 0) === 0, rows[0]);
  };
  for (const [t, where] of [["studio_shows", `id = '${SHOW}'`], ["studio_songs", `id = '${SONG}'`], ["studio_live", `id = '${LIVE}'`], ["studio_cameras", `id = '${CAM}'`], ["studio_signals", `live_id = '${LIVE}'`]]) {
    await none(U.adminB, `another school cannot see ${t}`, `select count(*) n from ${t} where ${where}`);
    await none(U.studentA, `a student cannot see ${t}`, `select count(*) n from ${t} where ${where}`);
    await none(U.parentA, `a parent cannot see ${t}`, `select count(*) n from ${t} where ${where}`);
  }
  check("the school's staff see the session's camera", Number((await as(U.teacherA, () => q(`select count(*) n from studio_cameras where id = '${CAM}'`)))[0].n) === 1);

  // Writing into another school is refused.
  let refused = false;
  try { await as(U.adminB, () => q(`insert into studio_shows (tenant_id, title) values ('${T.A}', 'Intruder')`)); } catch { refused = true; }
  check("another school cannot add a presentation to this school", refused);
  await as(U.adminB, () => q(`update studio_shows set title = 'Changed' where id = '${SHOW}'`));
  check("another school cannot change this school's presentation", (await q(`select title from studio_shows where id = '${SHOW}'`))[0].title === "Founders Day");
  refused = false;
  try { await as(U.studentA, () => q(`insert into studio_songs (tenant_id, title) values ('${T.A}', 'Student song')`)); } catch { refused = true; }
  check("a student cannot add songs", refused);

  // A camera or message cannot be tied to another school's session (even by the server).
  await q(`insert into studio_live (id, tenant_id, title, code_hash, code_expires_at) values ('${LIVE_B}', '${T.B}', 'Other school', 'h2', now() + interval '1 hour')`);
  refused = false;
  try { await q(`insert into studio_cameras (tenant_id, live_id, name, token_hash) values ('${T.A}', '${LIVE_B}', 'Sneaky', 't2')`); } catch { refused = true; }
  check("a camera cannot join another school's session under this school", refused);
  refused = false;
  try { await q(`insert into studio_signals (tenant_id, live_id, camera_id, to_camera, kind) values ('${T.B}', '${LIVE_B}', '${CAM}', true, 'bye')`); } catch { refused = true; }
  check("a message cannot reach a camera of another session", refused);
  refused = false;
  try { await q(`insert into studio_live (tenant_id, show_id, title, code_hash, code_expires_at) values ('${T.B}', '${SHOW}', 'x', 'h3', now())`); } catch { refused = true; }
  check("a session cannot use another school's presentation", refused);
  refused = false;
  try { await q(`insert into studio_live (tenant_id, title, code_hash, code_expires_at, max_cameras) values ('${T.A}', 'Too many', 'h4', now(), 6)`); } catch { refused = true; }
  check("no more than five cameras per session", refused);
  refused = false;
  try { await q(`insert into studio_live (tenant_id, title, code_hash, code_expires_at) values ('${T.B}', 'Same code', 'h2', now() + interval '1 hour')`); } catch { refused = true; }
  check("two live sessions cannot share a code", refused);

  // Wrong-code counts are the server's alone.
  await q(`insert into studio_tries (ip) values ('203.0.113.9')`);
  let tries = "refused";
  try { tries = (await as(U.adminA, () => q(`select count(*) n from studio_tries`)))[0].n; } catch { /* no access at all */ }
  check("staff cannot read the wrong-code log", tries === "refused" || Number(tries) === 0, tries);
  await q(`delete from studio_tries where ip = '203.0.113.9'`);

  await q(`delete from studio_live where id in ('${LIVE}', '${LIVE_B}')`);
  check("ending a session removes its cameras and messages", Number((await q(`select count(*) n from studio_cameras where id = '${CAM}'`))[0].n) === 0);
  await q(`delete from studio_shows where id = '${SHOW}'`);
  await q(`delete from studio_songs where id = '${SONG}'`);
}
