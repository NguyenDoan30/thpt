/* Public address of the teacher portal on GitHub Pages. */
window.SCHOOL_PORTAL_CONFIG = {
  teacherUrl: 'https://nguyendoan30.github.io/thpt/teacher-site/'
};

window.schoolTeacherPortalUrl = function () {
  try {
    const address = new URL(window.SCHOOL_PORTAL_CONFIG.teacherUrl);
    if (address.protocol !== 'https:' || address.username || address.password) return null;
    // On shared hosting, only the separate teacher directory is a valid destination.
    const teacherPath = new URL('./teacher-site/', window.location.href).pathname;
    if (address.origin === window.location.origin && address.pathname !== teacherPath) return null;
    return address.href;
  } catch (_) { return null; }
};
