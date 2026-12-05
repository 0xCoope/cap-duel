// Emulate the asynchronous D1 statement calls and transactional batches on
// real SQLite so the same fixture can be read by the original server as well.
export function d1(sqlite) {
  const pause = () => new Promise(resolve=>setImmediate(resolve));
  function statement(sql, args=[]) {
    const stmt=sqlite.prepare(sql);
    return {
      bind: (...values)=>statement(sql,values),
      async first() { await pause(); return stmt.get(...args) ?? null; },
      async all() { await pause(); return {results:stmt.all(...args)}; },
      async run() { await pause(); return {meta:stmt.run(...args)}; },
      invoke() {
        const results=stmt.all(...args);
        return {results, meta:{changes:sqlite.prepare('SELECT changes() AS n').get().n}};
      }
    };
  }
  return {prepare:statement,async batch(statements) {
    await pause();
    sqlite.exec('BEGIN');
    try { const rows=statements.map(s=>s.invoke()); sqlite.exec('COMMIT'); return rows; }
    catch(e) {sqlite.exec('ROLLBACK'); throw e;}
  }};
}
