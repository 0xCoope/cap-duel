/**
 * The same database, with the reads asked for at one moment sent to D1 as one batch.
 * The home screen asks some twenty small questions, most of them side by side (Promise.all), and each was a
 * request of its own. Sending a request and reading its answer takes processor time, of which the free plan
 * gives a request 10 ms.
 * Nothing else changes: first() and all() answer as before, and run() (a write) goes by itself, at once.
 * A batch is one transaction: when one of its reads fails, the others fail with it.
 */
export function gathered(db) {
  let waiting = [];
  const send = async () => {
    const asked = waiting;
    waiting = [];
    try {
      const answers = asked.length === 1 ? [await asked[0].statement.all()] : await db.batch(asked.map(a => a.statement));
      asked.forEach((a, i) => a.resolve(answers[i]));
    } catch (error) {
      asked.forEach(a => a.reject(error));
    }
  };
  const ask = statement => new Promise((resolve, reject) => {
    if (waiting.push({statement, resolve, reject}) === 1) queueMicrotask(send);
  });
  const wrap = statement => ({
    statement,
    bind:(...values) => wrap(statement.bind(...values)),
    all:() => ask(statement),
    first:async () => (await ask(statement)).results[0] ?? null,
    run:() => statement.run(),
  });
  return {
    prepare:query => wrap(db.prepare(query)),
    batch:statements => db.batch(statements.map(s => s.statement)),
  };
}
