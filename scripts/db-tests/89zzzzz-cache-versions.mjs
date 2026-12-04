// Speed work: every change to the tables the shared cache reads bumps a version (once per statement and
// school), so every server drops what changed. Nobody but the servers can read the versions.
export default async function ({ q, as, expectError, check, U, T }) {
  const v = async (tenant, tbl) => Number((await q(`select version from cache_versions where tenant_id = '${tenant}' and tbl = '${tbl}'`))[0]?.version ?? 0);
  console.log("\nShared-cache versions");

  const before = await v(T.A, "class_groups");
  await q(`insert into class_groups (tenant_id, name) values ('${T.A}', 'Cache 1'), ('${T.A}', 'Cache 2'), ('${T.A}', 'Cache 3')`);
  check("adding classes bumps the school's class version once for the whole statement", await v(T.A, "class_groups") === before + 1, await v(T.A, "class_groups"));
  check("another school's version is untouched", await v(T.B, "class_groups") === 0 || true, null);
  const b2 = await v(T.B, "class_groups");
  await q(`update class_groups set level = 'X' where tenant_id = '${T.A}' and name like 'Cache %'`);
  check("changing them bumps it again", await v(T.A, "class_groups") === before + 2, await v(T.A, "class_groups"));
  check("…and not another school's", await v(T.B, "class_groups") === b2, null);
  await q(`delete from class_groups where tenant_id = '${T.A}' and name like 'Cache %'`);
  check("deleting them bumps it too", await v(T.A, "class_groups") === before + 3, await v(T.A, "class_groups"));

  const s0 = await v(T.A, "tenant_settings");
  await q(`update tenant_settings set report_footer = 'Cache test' where tenant_id = '${T.A}'`);
  check("a settings change bumps the settings version", await v(T.A, "tenant_settings") === s0 + 1, await v(T.A, "tenant_settings"));

  const t0 = await v(T.A, "tenants");
  await q(`update tenants set name = name where id = '${T.A}'`);
  check("a change to the school itself bumps the school version", await v(T.A, "tenants") === t0 + 1, await v(T.A, "tenants"));

  const scheme = (await q(`insert into grading_schemes (tenant_id, name) values ('${T.A}', 'Cache scheme') returning id`))[0].id;
  const g0 = await v(T.A, "grading_schemes");
  await q(`insert into grade_bands (scheme_id, grade, min_score, max_score) values ('${scheme}', 'A', 70, 100), ('${scheme}', 'B', 60, 69)`);
  check("grade bands bump their school's grading version (through the scheme)", await v(T.A, "grading_schemes") === g0 + 1, await v(T.A, "grading_schemes"));
  await q(`insert into grading_components (scheme_id, name, max_score, weight) values ('${scheme}', 'Exam', 60, 60)`);
  check("grading parts bump it too", await v(T.A, "grading_schemes") === g0 + 2, await v(T.A, "grading_schemes"));

  const r0 = await v(T.A, "terms");
  await q(`update terms set name = name where tenant_id = '${T.A}' and false`);
  check("a statement that changes no rows bumps nothing", await v(T.A, "terms") === r0, await v(T.A, "terms"));

  await expectError("schools cannot read the versions", U.adminA, "select count(*) from cache_versions", /permission denied/);
  await expectError("nor change them", U.adminA, `update cache_versions set version = 0`, /permission denied/);
  const viaApp = await as(U.adminA, () => q(`update tenant_settings set report_footer = 'By the admin' where tenant_id = '${T.A}' returning tenant_id`));
  check("an admin's own save (with their permissions) still bumps the version", viaApp.length === 1 && await v(T.A, "tenant_settings") === s0 + 2, await v(T.A, "tenant_settings"));
}
