// Families are private from each other: a parent sees their own children and nobody else's, even in
// the same school (another family's child, that child's results, fees, attendance, wallet, health,
// the other parent's details and messages).
export default async function ({ q, as, check, U, T }) {
  console.log("\nParent privacy: another family in the same school");
  const KID = "e9000000-0000-0000-0000-000000000001", GUARD = "e9000000-0000-0000-0000-000000000002", CONV = "e9000000-0000-0000-0000-000000000003";
  const term = (await q(`select id from terms where tenant_id = '${T.A}' order by created_at limit 1`))[0]?.id
    ?? (await q(`with s as (insert into academic_sessions (tenant_id, name) values ('${T.A}', 'Privacy test') returning id)
                 insert into terms (tenant_id, session_id, name) select '${T.A}', id, 'Privacy term' from s returning id`))[0].id;
  // The other family, made by the server.
  await q(`insert into students (id, tenant_id, admission_no, first_name, last_name) values ('${KID}', '${T.A}', 'PRIV-1', 'Other', 'Child')`);
  await q(`insert into guardians (id, tenant_id, full_name, phone, email) values ('${GUARD}', '${T.A}', 'Other Parent', '+2348000009999', 'other.parent@example.com')`);
  await q(`insert into student_guardians (student_id, guardian_id, tenant_id) values ('${KID}', '${GUARD}', '${T.A}')`);
  await q(`insert into report_cards (tenant_id, term_id, student_id, status, average) values ('${T.A}', '${term}', '${KID}', 'published', 88)`);
  await q(`insert into fee_invoices (tenant_id, student_id, invoice_no, total) values ('${T.A}', '${KID}', 'PRIV-INV-1', 100000)`);
  await q(`insert into class_attendance (tenant_id, student_id, date, status) values ('${T.A}', '${KID}', current_date, 'absent')`);
  await q(`insert into wallets (student_id, tenant_id, balance) values ('${KID}', '${T.A}', 5000)`);
  await q(`insert into medical_profiles (student_id, tenant_id, allergies) values ('${KID}', '${T.A}', 'Peanuts')`);
  await q(`insert into conversations (id, tenant_id, guardian_id, student_id, subject, started_by) values ('${CONV}', '${T.A}', '${GUARD}', '${KID}', 'Private matter', 'guardian')`);
  await q(`insert into conversation_messages (tenant_id, conversation_id, sender_kind, sender_name, body) values ('${T.A}', '${CONV}', 'guardian', 'Other Parent', 'Private message')`);

  const sees = async (label, sql) => {
    const rows = await as(U.parentA, () => q(sql));
    check(`a parent cannot see ${label}`, Number(rows[0]?.n ?? 0) === 0, rows[0]);
  };
  await sees("another family's child", `select count(*) n from students where id = '${KID}'`);
  await sees("another child's results", `select count(*) n from report_cards where student_id = '${KID}'`);
  await sees("another child's fees", `select count(*) n from fee_invoices where student_id = '${KID}'`);
  await sees("another child's attendance", `select count(*) n from class_attendance where student_id = '${KID}'`);
  await sees("another child's wallet", `select count(*) n from wallets where student_id = '${KID}'`);
  await sees("another child's health record", `select count(*) n from medical_profiles where student_id = '${KID}'`);
  await sees("the other parent's name, phone or email", `select count(*) n from guardians where id = '${GUARD}'`);
  await sees("the link between the other parent and child", `select count(*) n from student_guardians where student_id = '${KID}'`);
  await sees("the other parent's messages with the school", `select count(*) n from conversation_messages where conversation_id = '${CONV}'`);
  const own = await as(U.parentA, () => q(`select count(*) n from guardians`));
  check("…and sees exactly one parent record: their own", Number(own[0]?.n) === 1, own[0]);
  // The staff of the school still see the family (they need to).
  const staff = await as(U.adminA, () => q(`select count(*) n from students where id = '${KID}'`));
  check("the school's admin still sees that child", Number(staff[0]?.n) === 1, staff[0]);
  // Leave the shared test school as it was (later tests count its students).
  await q(`delete from conversations where id = '${CONV}'`);
  await q(`delete from students where id = '${KID}'`);
  await q(`delete from guardians where id = '${GUARD}'`);
  await q(`delete from academic_sessions where tenant_id = '${T.A}' and name = 'Privacy test'`);
}
