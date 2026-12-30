/**
 * The numbered results of a run. Every row is printed exactly once, also if something before it
 * failed, so that a shorter list never looks like a complete one.
 */
export function createRows(titles, print = console.log) {
  const results = new Map();
  const line = (word, number, text) =>
    print(`${word} ${String(number).padStart(2)}  ${titles[number]}: ${text}`);

  /** A row passes only if its check returned without an error. */
  async function row(number, check) {
    if (!titles[number]) throw new Error(`There is no row ${number}`);
    try {
      const { text, link } = await check();
      results.set(number, "passed");
      line("PASS", number, `${text}\n         ${link}`);
    } catch (error) {
      results.set(number, "failed");
      line("FAIL", number, error.message);
    }
    return results.get(number) === "passed";
  }

  /** Runs what leads to these rows. Those it did not reach are skipped, with the reason. */
  async function part(numbers, run) {
    let reason = "a step before it failed";
    try {
      await run();
    } catch (error) {
      reason = error.message.split("\n")[0];
    }
    for (const number of numbers) {
      if (results.has(number)) continue;
      results.set(number, "skipped");
      line("SKIP", number, reason);
    }
  }

  const count = (result) => [...results.values()].filter((r) => r === result).length;
  return {
    row,
    part,
    summary() {
      const total = Object.keys(titles).length;
      const skipped = total - count("passed") - count("failed");
      return {
        complete: count("passed") === total,
        text: `${count("passed")} of ${total} passed` + (skipped ? `, ${skipped} skipped` : ""),
      };
    },
  };
}
