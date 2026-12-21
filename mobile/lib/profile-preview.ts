/** Tester-only profile remake. Server `is_tester` is the source of truth; email covers the first paint before GET /road. */
const TESTER_EMAIL = 'rkumar875675@gmail.com';

export function isProfilePreviewTester(opts: {
  email?: string | null;
  isTester?: boolean;
}): boolean {
  if (opts.isTester === true) return true;
  return (opts.email ?? '').trim().toLowerCase() === TESTER_EMAIL;
}
