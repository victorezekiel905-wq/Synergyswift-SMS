// Script marking (migration 11800) and the studio's other screens (11700): marking batches and scripts
// are the school's staff's only; students, parents and other schools see nothing; a script cannot be
// tied to another school's batch or student; one script per student per batch. Screens are server-only.
export default async function ({ q, as, check, U, T }) {
  console.log("\nScript marking: staff only, one school only");
  const BATCH = "e9200000-0000-0000-0000-000000000001", BATCH_B = "e9200000-0000-0000-0000-000000000002";
  const STU = "e9200000-0000-0000-0000-000000000003", STU_B = "e9200000-0000-0000-0000-000000000004", SCRIPT = "e9200000-0000-0000-0000-000000000005";
  await q(`insert into students (id, tenant_id, admission_no, first_name, last_name) values ('${STU}', '${T.A}', 'MK/1', 'Ada', 'Obi'), ('${STU_B}', '${T.B}', 'MK/2', 'Bola', 'Ade')`);

  const guide = JSON.stringify({ items: [{ n: "1", section: "objective", question: "", answer: "B", marks: 1 }, { n: "1", section: "theory", question: "Define", answer: "x", marks: 10 }], theory_best: null, notes: "" });
  await as(U.teacherA, () => q(`insert into marking_batches (id, tenant_id, title, guide) values ('${BATCH}', '${T.A}', 'Basic Science', '${guide}')`));
  check("a teacher can start a marking batch", Number((await q(`select count(*) n from marking_batches where id = '${BATCH}'`))[0].n) === 1);
  await as(U.teacherA, () => q(`insert into marking_scripts (id, tenant_id, batch_id, student_id, status, score, max_score) values ('${SCRIPT}', '${T.A}', '${BATCH}', '${STU}', 'marked', 7.5, 11)`));
  check("a teacher can add a student's script", Number((await q(`select count(*) n from marking_scripts where id = '${SCRIPT}'`))[0].n) === 1);

  for (const [t, where] of [["marking_batches", `id = '${BATCH}'`], ["marking_scripts", `id = '${SCRIPT}'`]]) {
    for (const [who, label] of [[U.adminB, "another school"], [U.studentA, "a student"], [U.parentA, "a parent"]]) {
      const rows = await as(who, () => q(`select count(*) n from ${t} where ${where}`));
      check(`${label} cannot see ${t}`, Number(rows[0]?.n ?? 0) === 0, rows[0]);
    }
  }

  let refused = false;
  try { await as(U.adminB, () => q(`insert into marking_batches (tenant_id, title) values ('${T.A}', 'Intruder')`)); } catch { refused = true; }
  check("another school cannot add a batch to this school", refused);
  await as(U.adminB, () => q(`update marking_scripts set score = 0 where id = '${SCRIPT}'`));
  check("another school cannot change a script's score", Number((await q(`select score from marking_scripts where id = '${SCRIPT}'`))[0].score) === 7.5);
  refused = false;
  try { await as(U.studentA, () => q(`update marking_scripts set score = 11 where id = '${SCRIPT}' returning id`)).then(r => { if (!r.length) throw new Error("no rows"); }); } catch { refused = true; }
  check("a student cannot change their own score", refused && Number((await q(`select score from marking_scripts where id = '${SCRIPT}'`))[0].score) === 7.5);

  // Ties across schools are refused, even by the server.
  await q(`insert into marking_batches (id, tenant_id, title) values ('${BATCH_B}', '${T.B}', 'Other school')`);
  refused = false;
  try { await q(`insert into marking_scripts (tenant_id, batch_id) values ('${T.A}', '${BATCH_B}')`); } catch { refused = true; }
  check("a script cannot go into another school's batch", refused);
  refused = false;
  try { await q(`insert into marking_scripts (tenant_id, batch_id, student_id) values ('${T.A}', '${BATCH}', '${STU_B}')`); } catch { refused = true; }
  check("a script cannot be another school's student's", refused);
  refused = false;
  try { await q(`insert into marking_scripts (tenant_id, batch_id, student_id) values ('${T.A}', '${BATCH}', '${STU}')`); } catch { refused = true; }
  check("one script per student in a batch", refused);
  await q(`insert into marking_scripts (tenant_id, batch_id, student_name) values ('${T.A}', '${BATCH}', 'Visitor one'), ('${T.A}', '${BATCH}', 'Visitor two')`);
  check("scripts not linked to a student can be several", Number((await q(`select count(*) n from marking_scripts where batch_id = '${BATCH}' and student_id is null`))[0].n) === 2);
  refused = false;
  try { await q(`insert into marking_batches (tenant_id, title, strictness) values ('${T.A}', 'x', 'harsh')`); } catch { refused = true; }
  check("strictness is lenient, balanced or strict", refused);
  refused = false;
  try { await q(`update marking_scripts set status = 'done' where id = '${SCRIPT}'`); } catch { refused = true; }
  check("a script's status is one of new, marked, checked, failed", refused);

  // A student leaving keeps the marks (the script stays, unlinked); deleting the batch removes its scripts.
  await q(`delete from students where id = '${STU}'`);
  check("a deleted student's script stays, unlinked", (await q(`select student_id from marking_scripts where id = '${SCRIPT}'`))[0]?.student_id === null);
  await q(`delete from marking_batches where id in ('${BATCH}', '${BATCH_B}')`);
  check("deleting a batch removes its scripts", Number((await q(`select count(*) n from marking_scripts where batch_id = '${BATCH}'`))[0].n) === 0);
  await q(`delete from students where id = '${STU_B}'`);

  console.log("\nStudio other screens: server only");
  await q(`insert into studio_screens (tenant_id, code_hash, view_key) values ('${T.A}', 'sc1', 'key-one-0000000000000000000000000000000000')`);
  for (const [who, label] of [[U.adminA, "the school's admin"], [U.teacherA, "a teacher"], [U.studentA, "a student"]]) {
    let seen = "refused";
    try { seen = (await as(who, () => q(`select count(*) n from studio_screens`)))[0].n; } catch { /* no access at all */ }
    check(`${label} cannot read screen keys`, seen === "refused" || Number(seen) === 0, seen);
  }
  refused = false;
  try { await q(`insert into studio_screens (tenant_id, code_hash, view_key) values ('${T.B}', 'sc1', 'key-two-0000000000000000000000000000000000')`); } catch { refused = true; }
  check("two open screen sessions cannot share a code", refused);
  await q(`delete from studio_screens where code_hash = 'sc1'`);
}
