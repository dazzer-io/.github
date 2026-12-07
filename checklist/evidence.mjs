// What the test runners report, read the one way CL5 and CL6 both read it: the JUnit and LCOV
// files Node's own test runner writes through its built-in junit and lcov reporters. Nothing here
// reads a test's or a workflow's text; a file counts only when a runner reported it.

const ATTR = (tag, name) => new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(tag)?.slice(2).find((v) => v !== undefined);
const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// The test files with at least one test that ran: each testcase's file, else its testsuite's file
// or name. A testcase carrying <skipped> did not run, so a file whose every test skipped is absent.
export function executedTests(junitTexts) {
  const ran = new Set();
  for (const text of junitTexts) {
    const suites = [];
    for (const m of String(text).matchAll(/<(\/?)(testsuite|testcase)\b([^>]*?)(\/?)>/g)) {
      const [, close, tag, attrs, selfClose] = m;
      if (tag === 'testsuite') {
        if (close) suites.pop();
        else if (!selfClose) suites.push(ATTR(attrs, 'file') ?? ATTR(attrs, 'name'));
        continue;
      }
      if (close) continue;
      const body = selfClose ? '' : String(text).slice(m.index + m[0].length, String(text).indexOf('</testcase>', m.index));
      if (/<skipped\b/.test(body)) continue;
      const file = ATTR(attrs, 'file') ?? suites.findLast((s) => s);
      if (file) ran.add(unescape(file));
    }
  }
  return ran;
}

// Each source file with LH above 0 in some LCOV record (SF and LH per record).
export function coveredFiles(lcovTexts) {
  const covered = new Set();
  for (const text of lcovTexts) {
    let file = null;
    for (const line of String(text).split(/\r?\n/)) {
      if (line.startsWith('SF:')) file = line.slice(3);
      else if (line.startsWith('LH:') && file !== null && Number(line.slice(3)) > 0) covered.add(file);
      else if (line === 'end_of_record') file = null;
    }
  }
  return covered;
}
