/* Live school data stays in memory; demo changes are isolated to this browser. */
(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
  const icon = name => '<svg aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const yearLabel = year => String(year || '').replace('-', ' – ');
  const identity = value => String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
  const fold = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLocaleLowerCase('vi');
  const initials = value => String(value || '').trim().split(/\s+/).filter(Boolean).slice(-2).map(part => part[0]).join('').toLocaleUpperCase('vi') || 'GV';
  const dayLabels = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  let client = null, user = null, schools = [], selectedSchool = '', portal = null;
  let generation = 0, operation = 0, view = 'home', loading = false, failure = '';
  let poll = null, rosterClass = '', rosterSearch = '', rosterPreviousFocus = null;
  let rosterSubject = '', rosterAssessmentId = '', rosterAssessmentTitle = '', rosterScores = {}, gradebooks = [], gradebookLoading = false, gradebookSaving = false, gradebookMessage = '', gradebookMessageError = false;
  let demoMode = false;
  let passwordBusy = false;
  const DEMO_STORAGE_KEY = 'thpt-teacher-demo-v1';
  const requests = new Set();
  const homework = window.createTeacherHomework({
    $, esc, icon, yearLabel, rpc, stillActive, saveDemoData,
    getContext: () => ({portal, selectedSchool, user, client, demoMode, generation, operation}),
    renderPage: () => { if (view === 'homework' && portal) render(); },
    onBusy: value => { $('#teacherSchool').disabled = $('#teacherYear').disabled = value || loading; },
  });

  function makeDemoData() {
    const classes = [
      {id:'demo-10a2',name:'10A2',grade:'Khối 10',room:'',isHomeroom:false},
      {id:'demo-12a2',name:'12A2',grade:'Khối 12',room:'',isHomeroom:false}
    ];
    const schedule = [
      {classId:'demo-12a2',day:1,period:1,subject:'Toán',room:''},
      {classId:'demo-10a2',day:2,period:2,subject:'Toán',room:''},
      {classId:'demo-12a2',day:2,period:4,subject:'Toán',room:''},
      {classId:'demo-10a2',day:3,period:3,subject:'Toán',room:''},
      {classId:'demo-12a2',day:4,period:2,subject:'Toán',room:''},
      {classId:'demo-10a2',day:5,period:1,subject:'Toán',room:''}
    ];
    const students = Array.from({length:39}, (_, index) => ({
      id:'demo-student-' + String(index + 1).padStart(2, '0'),
      classId:index < 20 ? 'demo-10a2' : 'demo-12a2',
      fullName:'Học sinh mẫu ' + String(index + 1).padStart(2, '0'),
      birthDate:(index < 20 ? '2010' : '2008') + '-' + String(index % 12 + 1).padStart(2, '0') + '-' + String(index % 27 + 1).padStart(2, '0'),
      isSample:true
    }));
    const teacher = {name:'Giáo viên mẫu',email:'giaovien.demo@example.test',phone:'0000 000 000',status:'Đang giảng dạy',subjects:['Toán']};
    const demo = {
      school:{name:'THPT Lê Quý Đôn',avatar:null}, teacher,
      years:['2026-2027','2025-2026','2024-2025'], current:'2026-2027',
      classes, schedule, studentProfiles:students, gradebooks:[], homework:[],
      assignments:[...new Map(schedule.map(item => [item.classId + '|' + item.subject, {classId:item.classId,subject:item.subject,teacher:teacher.name,isHomeroom:false}])).values()]
    };
    try {
      const saved = JSON.parse(localStorage.getItem(DEMO_STORAGE_KEY) || 'null');
      if (saved && saved.teacher && typeof saved.teacher === 'object') Object.assign(demo.teacher, saved.teacher);
      if (Array.isArray(saved?.schedule)) demo.schedule = saved.schedule.filter(item => item && demo.classes.some(classItem => classItem.id === item.classId) && Number(item.day) >= 1 && Number(item.day) <= 6 && Number(item.period) >= 1 && Number(item.period) <= 15 && typeof item.subject === 'string').map(item => ({classId:item.classId,day:Number(item.day),period:Number(item.period),subject:item.subject,room:String(item.room || '')}));
      if (Array.isArray(saved?.gradebooks)) demo.gradebooks = saved.gradebooks.filter(item => item && demo.classes.some(classItem => classItem.id === item.classId) && typeof item.subject === 'string' && typeof item.title === 'string' && item.scores && typeof item.scores === 'object' && !Array.isArray(item.scores));
      if (Array.isArray(saved?.homework)) demo.homework = saved.homework.filter(item => item && typeof item.id === 'string' && demo.years.includes(item.year) && demo.classes.some(c => c.id === item.classId));
      if (demo.years.includes(saved?.current)) demo.current = saved.current;
    } catch (error) {}
    demo.assignments = [...new Map(demo.schedule.map(item => [item.classId + '|' + item.subject, {classId:item.classId,subject:item.subject,teacher:demo.teacher.name,isHomeroom:false}])).values()];
    return demo;
  }
  function saveDemoData() {
    if (!demoMode || !portal) return false;
    try {
      localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify({teacher:portal.teacher,schedule:portal.schedule,current:portal.current,gradebooks:portal.gradebooks || [],homework:portal.homework || []}));
      return true;
    } catch (error) { return false; }
  }

  function setStatus(message, error = false) {
    $('#teacherStatus').textContent = message;
    $('#teacherStatus').dataset.state = error ? 'error' : demoMode ? 'demo' : 'ready';
  }
  function cancelRequests() {
    for (const controller of requests) controller.abort();
    requests.clear();
  }
  function stillActive(at, sequence) {
    return !!user && at === generation && sequence === operation;
  }
  function stopped() { return new DOMException('Yêu cầu đã kết thúc.', 'AbortError'); }
  async function rpc(name, args, at, sequence) {
    const activeClient = client, expectedUser = user?.id;
    if (!activeClient || !expectedUser || !stillActive(at, sequence)) throw stopped();
    const session = await activeClient.auth.getSession();
    if (!stillActive(at, sequence)) throw stopped();
    if (session.error) throw session.error;
    if (session.data?.session?.user?.id !== expectedUser || !session.data.session.access_token) throw {status: 401};
    const controller = new AbortController(); requests.add(controller);
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const result = await activeClient.rpc(name, args).setHeader('Authorization', 'Bearer ' + session.data.session.access_token).abortSignal(controller.signal);
      if (!stillActive(at, sequence)) throw stopped();
      if (result.error) throw result.error;
      return result.data;
    } finally { clearTimeout(timeout); requests.delete(controller); }
  }
  function messageFor(error) {
    const code = String(error?.code || '');
    if (code === 'PGRST202' || code === '42883') return 'Nhà trường chưa hoàn tất thiết lập trang giáo viên. Vui lòng liên hệ quản trị viên.';
    if (Number(error?.status) === 401 || code === 'PGRST301') return 'Phiên đăng nhập không còn hợp lệ. Vui lòng đăng xuất và đăng nhập lại.';
    if (code === '42501' || /teacher_access|not_authorized|access_denied/i.test(error?.message || '')) return 'Tài khoản chưa được cấp quyền xem trường này. Vui lòng liên hệ quản trị viên.';
    return 'Chưa tải được dữ liệu giáo viên. Kiểm tra kết nối mạng rồi thử cập nhật lại.';
  }
  function normalizePortal(value) {
    if (!value || !value.school || !value.teacher || !Array.isArray(value.years) || !Array.isArray(value.classes) || !Array.isArray(value.schedule) || !Array.isArray(value.assignments)) throw new Error('invalid_portal');
    return {...value, studentProfiles: Array.isArray(value.studentProfiles) ? value.studentProfiles : [], gradebooks: Array.isArray(value.gradebooks) ? value.gradebooks : []};
  }
  function setLoading(value) {
    loading = value;
    $('#teacherRefresh').disabled = value;
    $('#teacherSchool').disabled = $('#teacherYear').disabled = value;
    $('#teacherPage').setAttribute('aria-busy', String(value));
  }
  function setBrand() {
    const name = portal?.school?.name || schools.find(school => school.owner_id === selectedSchool)?.school?.name || 'Cổng giáo viên';
    $('#schoolName').textContent = name;
    const avatar = portal?.school?.avatar || null;
    $('#schoolMark').innerHTML = avatar && /^data:image\/png;base64,/.test(avatar) ? '<img src="' + esc(avatar) + '" alt="">' : icon('school');
    const image = $('#schoolMark img');
    image?.addEventListener('error', () => { if (image.isConnected && $('#schoolMark img') === image) $('#schoolMark').innerHTML = icon('school'); }, {once:true});
    document.title = (portal?.teacher?.name ? portal.teacher.name + ' — ' : '') + name + ' | Cổng giáo viên';
    $('#teacherInitials').textContent = initials(portal?.teacher?.name);
    $('#currentAccountName').textContent = demoMode ? (portal?.teacher?.email || 'giaovien.demo@example.test') : (user?.email || '');
    $('#accountRole').textContent = demoMode ? 'Bản demo · chỉ lưu trên thiết bị' : 'Tài khoản giáo viên';
    $('#sideNoteTitle').textContent = demoMode ? 'Đang dùng dữ liệu mẫu' : 'Đồng hành cùng học sinh';
    $('#sideNoteCopy').textContent = demoMode ? 'Mọi chỉnh sửa chỉ lưu trong trình duyệt này; không gửi lên nhà trường.' : 'Lịch dạy và lớp học được cập nhật từ phân công của nhà trường.';
    $('#teacherDemoEdit').hidden = !demoMode;
    $('#teacherRefresh').title = demoMode ? 'Làm mới bản demo' : 'Cập nhật dữ liệu';
    $('#teacherRefresh').setAttribute('aria-label', demoMode ? 'Làm mới bản demo' : 'Cập nhật dữ liệu');
  }
  function updateSelectors() {
    const schoolSelect = $('#teacherSchool'), yearSelect = $('#teacherYear');
    schoolSelect.innerHTML = schools.map(school => '<option value="' + esc(school.owner_id) + '">' + esc(school.school?.name || 'Trường học') + '</option>').join('');
    schoolSelect.value = selectedSchool;
    schoolSelect.hidden = schools.length < 2;
    yearSelect.innerHTML = (portal?.years || []).map(year => '<option value="' + esc(year) + '">Năm học ' + esc(yearLabel(year)) + '</option>').join('');
    yearSelect.value = portal?.current || '';
    yearSelect.hidden = !portal;
  }
  function startPolling() {
    if (poll) clearInterval(poll);
    if (demoMode) return;
    poll = setInterval(() => { if (!document.hidden && user && !loading) refresh(); }, 30000);
  }
  async function refresh({owner = selectedSchool, year = portal?.current || null} = {}) {
    if (editingPassword()) { updateSelectors(); return; }
    if (demoMode) { render(); setStatus('BẢN DEMO · dữ liệu mẫu, chỉ lưu trên thiết bị này.'); return; }
    if (!user || !client || loading || homework.busy() || (view === 'homework' && document.activeElement?.closest('#teacherHomeworkForm')) || $('#appRoot').hidden) return;
    const at = generation, sequence = ++operation;
    cancelRequests();
    setLoading(true); failure = '';
    setStatus('Đang cập nhật dữ liệu…');
    try {
      const rows = await rpc('list_teacher_schools', {}, at, sequence);
      if (!Array.isArray(rows)) throw new Error('invalid_schools');
      schools = rows.filter(school => typeof school.owner_id === 'string' && school.school);
      const nextOwner = schools.some(school => school.owner_id === owner) ? owner : schools[0]?.owner_id || '';
      if (nextOwner !== selectedSchool) { closeRoster(); year = null; }
      selectedSchool = nextOwner;
      if (!selectedSchool) { portal = null; homework.reset(); closeRoster(); }
      else {
        const next = normalizePortal(await rpc('get_teacher_portal', {p_owner_id:selectedSchool, p_year:year}, at, sequence));
        if (portal?.current !== next.current) closeRoster();
        portal = next;
        if (rosterClass && !portal.classes.some(item => item.id === rosterClass)) closeRoster();
      }
      if (!stillActive(at, sequence)) return;
      updateSelectors(); setBrand(); render();
      if (rosterClass) renderRosterRows();
      if (view === 'homework' && portal) homework.activate();
      setStatus(portal ? 'Đã cập nhật lúc ' + new Intl.DateTimeFormat('vi-VN', {hour:'2-digit',minute:'2-digit'}).format(new Date()) : 'Chưa có trường học được liên kết với tài khoản.');
    } catch (error) {
      if (!stillActive(at, sequence)) return;
      failure = messageFor(error); portal = null; homework.reset(); closeRoster();
      updateSelectors(); setBrand(); render(); setStatus(failure, true);
    } finally { if (stillActive(at, sequence)) setLoading(false); }
  }
  const classById = id => portal?.classes.find(item => item.id === id);
  function classSubjects(id) { return [...new Set((portal?.assignments || []).filter(item => item.classId === id).map(item => item.subject).filter(Boolean))]; }
  function homeroom(item) { return item.isHomeroom === true || identity(item.teacher) === identity(portal?.teacher?.name); }
  const rosterFor = id => (portal?.studentProfiles || []).filter(student => student.classId === id);
  function empty(title, copy, action = '') {
    return '<section class="surface empty"><div class="empty-icon">' + icon('book') + '</div><strong>' + esc(title) + '</strong><p>' + esc(copy) + '</p>' + action + '</section>';
  }
  function stat(label, value, detail, symbol, tone = '') {
    return '<div class="stat-card"><div class="stat-top"><span class="stat-label">' + esc(label) + '</span><span class="stat-icon ' + tone + '">' + icon(symbol) + '</span></div><div class="stat-value">' + esc(value) + '</div><div class="stat-foot">' + esc(detail) + '</div></div>';
  }
  function render() {
    const labels = {home:'Trang chủ',schedule:'Lịch dạy',classes:'Lớp phụ trách',profile:'Hồ sơ của tôi',homework:'Giao bài tập',assessments:'Bài kiểm tra'};
    $('#teacherBreadcrumb').textContent = labels[view];
    document.querySelectorAll('[data-teacher-view]').forEach(button => {
      button.classList.toggle('active', button.dataset.teacherView === view);
      if (button.dataset.teacherView === view) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
    });
    if (view === 'profile' && portal && editingPassword()) return;
    if (!portal) {
      $('#teacherPage').innerHTML = failure ? empty('Chưa tải được dữ liệu', failure, '<button class="btn btn-primary" type="button" data-teacher-retry>Thử lại</button>') : empty('Tài khoản chưa được liên kết', 'Vui lòng liên hệ quản trị viên nhà trường để liên kết email đăng nhập với hồ sơ giáo viên. Sau khi được cấp quyền, bấm cập nhật để xem lịch dạy và lớp phụ trách.', '<button class="btn btn-primary" type="button" data-teacher-retry>' + icon('refresh') + ' Cập nhật</button>');
      return;
    }
    if (view !== 'home') {
      $('#teacherPage').innerHTML = view === 'schedule' ? renderSchedule() : view === 'classes' ? renderClasses() : view === 'homework' ? homework.render() : view === 'assessments' ? renderAssessments() : renderProfile();
      if (view === 'homework') homework.hydrate();
      return;
    }
    const profile = portal.teacher;
    const days = new Intl.DateTimeFormat('vi-VN', {weekday:'long',timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());
    const date = new Intl.DateTimeFormat('vi-VN', {day:'2-digit',month:'long',year:'numeric',timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());
    const hero = '<section class="hero"><div><div class="eyebrow">Không gian dành cho thầy cô</div><h1>Xin chào, ' + esc(profile.name) + '</h1><p>Cùng theo dõi lịch dạy và đồng hành cùng học sinh mỗi ngày.</p></div><div class="hero-date">' + esc(days) + '<strong>' + esc(date) + '</strong></div></section>';
    const stats = '<div class="stats">' + stat('Lớp phụ trách', portal.classes.length, 'Theo phân công trong năm học', 'book') + stat('Tiết dạy mỗi tuần', portal.schedule.length, 'Theo thời khóa biểu hiện tại', 'clock') + '</div>';
    $('#teacherPage').innerHTML = '<div id="teacherHome">' + hero + stats + '<div class="class-grid home-tools"><section class="surface homework-entry"><div><div class="homework-entry-title">' + icon('book') + '<h2>Giao bài tập</h2></div><p>Chuẩn bị bài tập theo lớp và môn học, đặt hạn nộp và lưu lại để theo dõi.</p></div><button class="btn btn-primary" type="button" data-teacher-view="homework">Giao bài tập</button></section><section class="surface homework-entry"><div><div class="homework-entry-title">' + icon('book') + '<h2>Bài kiểm tra</h2></div><p>Tạo bài kiểm tra theo lớp và môn học, rồi nhập điểm cho từng học sinh.</p></div><button class="btn btn-primary" type="button" data-teacher-view="assessments">Quản lý bài kiểm tra</button></section></div></div>';
  }
  function renderAssessments() {
    const head = '<div class="section-head"><div><h2>Bài kiểm tra</h2><p>Chọn lớp và môn học để tạo bài kiểm tra, xem điểm và nhập điểm cho từng học sinh trong năm học ' + esc(yearLabel(portal.current)) + '.</p></div></div>';
    const entries = portal.classes.flatMap(item => classSubjects(item.id).map(subject => ({item, subject})));
    if (!entries.length) return head + empty('Chưa có môn được phân công', 'Khi nhà trường phân công lớp và môn học, bạn có thể tạo bài kiểm tra và nhập điểm tại đây.');
    return head + '<div class="class-grid assessment-grid">' + entries.map(({item, subject}) => {
      const books = (portal.gradebooks || []).filter(book => book.classId === item.id && book.subject === subject && (!book.year || book.year === portal.current));
      const bookInfo = books.length ? '<p><strong>' + books.length + ' bài kiểm tra đã tạo</strong></p><p>' + esc(books.map(book => book.title).join(', ')) + '</p>' : '<p>Tạo bài kiểm tra và nhập điểm từng học sinh.</p>';
      return '<section class="surface class-card assessment-card"><div class="class-card-top"><div class="class-mark">' + esc(subject) + '</div><span class="badge">' + esc(item.name) + '</span></div><div class="class-details">' + bookInfo + '</div><button class="btn btn-primary" type="button" data-teacher-assessment="' + esc(item.id) + '" data-teacher-subject="' + esc(subject) + '">Mở sổ điểm ' + icon('arrow') + '</button></section>';
    }).join('') + '</div>';
  }
  function renderSchedule() {
    const head = '<div class="section-head"><div><h2>Thời khóa biểu của tôi</h2><p>Lịch của tất cả lớp được phân công trong năm học ' + esc(yearLabel(portal.current)) + '.</p></div></div>';
    const lessons = portal.schedule;
    if (!lessons.length) return head + empty('Chưa có tiết dạy', 'Nhà trường chưa xếp thời khóa biểu cho thầy cô trong năm học này.');
    const today = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(new Intl.DateTimeFormat('en-US', {weekday:'short',timeZone:'Asia/Ho_Chi_Minh'}).format(new Date()));
    const maxPeriod = Math.max(5, ...lessons.map(item => Math.max(0, Math.min(15, Number(item.period) || 0))));
    const tones = new Map([...new Set(lessons.map(item => item.subject))].map((subject,index) => [subject, ['', 'tone-blue', 'tone-gold'][index % 3]]));
    let body = '';
    for (let period = 1; period <= maxPeriod; period++) {
      body += '<tr><th scope="row">Tiết ' + period + '</th>';
      for (let day = 1; day <= 6; day++) {
        const items = lessons.filter(item => Number(item.day) === day && Number(item.period) === period).sort((a,b) => String(classById(a.classId)?.name || '').localeCompare(String(classById(b.classId)?.name || ''), 'vi'));
        body += '<td>' + (items.length ? items.map(item => '<div class="lesson ' + tones.get(item.subject) + '"><strong>' + esc(item.subject) + '</strong><span>' + esc(classById(item.classId)?.name || 'Lớp học') + '</span>' + (item.room ? '<small>Phòng ' + esc(item.room) + '</small>' : '') + '</div>').join('') : '<div class="lesson-empty" aria-label="Không có tiết dạy">—</div>') + '</td>';
      }
      body += '</tr>';
    }
    return head + '<section class="surface"><div class="schedule-head"><strong>' + icon('calendar') + ' Lịch giảng dạy trong tuần</strong><span class="week-tag">' + lessons.length + ' tiết / tuần</span></div><div class="schedule-scroll"><table class="schedule-table" aria-label="Lịch dạy hằng tuần"><thead><tr><th scope="col">Buổi sáng</th>' + dayLabels.map((label,index) => '<th scope="col"' + (today === index + 1 ? ' class="today"' : '') + '>' + label + (today === index + 1 ? ' · Hôm nay' : '') + '</th>').join('') + '</tr></thead><tbody>' + body + '</tbody></table></div><div class="schedule-note">Lịch dạy được cập nhật từ thời khóa biểu của nhà trường. Nếu cần điều chỉnh, vui lòng liên hệ bộ phận phụ trách.</div></section>';
  }
  function renderClasses() {
    const head = '<div class="section-head"><div><h2>Lớp được phân công</h2><p>Các lớp giảng dạy và chủ nhiệm trong năm học ' + esc(yearLabel(portal.current)) + '.</p></div></div>';
    if (!portal.classes.length) return head + empty('Chưa có lớp phụ trách', 'Nhà trường chưa phân công lớp giảng dạy hoặc chủ nhiệm cho thầy cô trong năm học này.');
    return head + '<div class="class-grid">' + portal.classes.map(item => {
      const subjects = classSubjects(item.id), roster = rosterFor(item.id);
      return '<section class="surface class-card"><div class="class-card-top"><div class="class-mark">' + esc(item.name) + '</div><span class="badge ' + (homeroom(item) ? 'gold' : '') + '">' + (homeroom(item) ? 'Chủ nhiệm' : 'Giảng dạy') + '</span></div><div class="class-details"><p>' + esc(item.grade || '') + ' · <strong>' + roster.length + ' hồ sơ học sinh</strong></p><p>Môn dạy: <strong>' + esc(subjects.join(', ') || 'Chưa phân công môn') + '</strong></p>' + (item.room ? '<p>Phòng học: <strong>' + esc(item.room) + '</strong></p>' : '') + '</div><button class="btn btn-secondary" type="button" data-teacher-roster="' + esc(item.id) + '" aria-label="Xem học sinh lớp ' + esc(item.name) + '">Danh sách học sinh ' + icon('arrow') + '</button></section>';
    }).join('') + '</div>';
  }
  function renderProfile() {
    const profile = portal.teacher;
    return '<div class="section-head"><div><h2>Hồ sơ của tôi</h2><p>Thông tin do nhà trường quản lý và cập nhật.</p></div></div><section class="surface profile-panel"><div class="profile-heading"><div class="profile-avatar">' + esc(initials(profile.name)) + '</div><div><h3>' + esc(profile.name) + '</h3><span class="badge">' + esc(profile.status || 'Giáo viên') + '</span></div></div><dl class="profile-grid"><div><dt>Email hồ sơ</dt><dd>' + esc(profile.email || 'Chưa cập nhật') + '</dd></div><div><dt>Số điện thoại</dt><dd>' + esc(profile.phone || 'Chưa cập nhật') + '</dd></div><div><dt>Môn giảng dạy</dt><dd>' + esc((profile.subjects || []).join(', ') || 'Chưa cập nhật') + '</dd></div><div><dt>Lớp chủ nhiệm</dt><dd>' + esc(portal.classes.filter(homeroom).map(item => item.name).join(', ') || 'Chưa phân công') + '</dd></div><div><dt>Email đăng nhập</dt><dd>' + esc(user?.email || '') + '</dd></div><div><dt>Trường học</dt><dd>' + esc(portal.school.name) + '</dd></div></dl><div class="profile-note">Nếu thông tin cần thay đổi, vui lòng liên hệ quản trị viên nhà trường để cập nhật hồ sơ.</div></section>' + renderPassword();
  }
  function editingPassword() {
    const form = $('#teacherPasswordForm');
    return !!form && (passwordBusy || form.contains(document.activeElement) || [...form.querySelectorAll('input')].some(input => input.value));
  }
  function renderPassword() {
    const disabled = demoMode || !user?.email || !client;
    return '<section class="surface teacher-password-panel" aria-labelledby="teacherPasswordTitle">' +
      '<h3 id="teacherPasswordTitle">Đổi mật khẩu</h3><p id="teacherPasswordHelp">' + (disabled ? 'Đăng nhập bằng tài khoản giáo viên thật để đổi mật khẩu. Bản demo không có mật khẩu.' : 'Nhập đúng mật khẩu cũ và xác nhận mật khẩu mới hai lần. Sau khi đổi, thầy cô đăng nhập lại bằng mật khẩu mới.') + '</p>' +
      '<form id="teacherPasswordForm" aria-describedby="teacherPasswordHelp" novalidate><fieldset' + (disabled || passwordBusy ? ' disabled' : '') + '><legend class="sr-only">Thông tin đổi mật khẩu</legend>' +
      '<label for="currentPassword">Mật khẩu cũ</label><input id="currentPassword" name="currentPassword" type="password" autocomplete="current-password" required aria-describedby="teacherPasswordMessage">' +
      '<label for="newPassword">Mật khẩu mới</label><input id="newPassword" name="newPassword" type="password" autocomplete="new-password" minlength="8" required aria-describedby="teacherNewPasswordHelp teacherPasswordMessage">' +
      '<p id="teacherNewPasswordHelp" class="password-hint">Ít nhất 8 ký tự và khác mật khẩu cũ.</p>' +
      '<label for="confirmPassword">Nhập lại mật khẩu mới</label><input id="confirmPassword" name="confirmPassword" type="password" autocomplete="new-password" minlength="8" required aria-describedby="teacherPasswordMessage">' +
      '<button class="btn btn-primary" type="submit">Đổi mật khẩu</button></fieldset><p id="teacherPasswordMessage" class="password-message" role="alert" aria-live="polite"></p></form></section>';
  }
  function passwordError(error) {
    const code = error?.code || '';
    if (code === 'current_required') return 'Vui lòng nhập mật khẩu cũ.';
    if (code === 'new_required') return 'Vui lòng nhập mật khẩu mới.';
    if (code === 'confirmation_required') return 'Vui lòng nhập lại mật khẩu mới để xác nhận.';
    if (code === 'password_mismatch') return 'Hai lần nhập mật khẩu mới chưa trùng nhau.';
    if (code === 'password_too_short') return 'Mật khẩu mới phải có ít nhất 8 ký tự.';
    if (code === 'same_password') return 'Mật khẩu mới phải khác mật khẩu cũ.';
    if (['invalid_credentials','current_password_mismatch','current_password_required'].includes(code)) return 'Mật khẩu cũ chưa đúng. Vui lòng kiểm tra và nhập lại.';
    if (code === 'weak_password') return 'Mật khẩu mới chưa đáp ứng yêu cầu bảo mật của nhà trường. Hãy dùng mật khẩu dài hơn, có chữ hoa, chữ thường, số và ký tự đặc biệt.';
    if (code.includes('rate_limit') || error?.status === 429) return 'Thầy cô đã thử quá nhiều lần. Vui lòng chờ một lúc rồi thử lại.';
    if (['session_changed','session_not_found','refresh_token_not_found','reauthentication_needed','reauthentication_not_valid','email_not_confirmed'].includes(code)) return 'Phiên xác thực đã thay đổi hoặc cần xác minh thêm. Vui lòng đăng nhập lại rồi thử đổi mật khẩu.';
    if (code === 'password_update_unconfirmed') return 'Chưa xác nhận được kết quả đổi mật khẩu. Vui lòng đăng nhập lại để kiểm tra trước khi thử tiếp.';
    return 'Chưa đổi được mật khẩu. Kiểm tra kết nối rồi thử lại; nếu vẫn gặp lỗi, hãy liên hệ quản trị viên nhà trường.';
  }
  async function changeTeacherPassword(form) {
    if (passwordBusy) return;
    const message = form.querySelector('#teacherPasswordMessage'), fields = form.querySelector('fieldset'), button = form.querySelector('button');
    const current = form.querySelector('#currentPassword'), next = form.querySelector('#newPassword'), confirmation = form.querySelector('#confirmPassword');
    message.textContent = '';
    form.querySelectorAll('input').forEach(input => input.removeAttribute('aria-invalid'));
    if (demoMode || !user?.email || !client) { message.textContent = 'Vui lòng đăng nhập bằng tài khoản giáo viên thật để đổi mật khẩu.'; return; }
    if (!window.TeacherPassword || typeof window.schoolAppAuthHooks.finishPasswordChange !== 'function') { message.textContent = 'Chưa tải được chức năng đổi mật khẩu. Vui lòng tải lại trang rồi thử lại.'; return; }
    const userId = user.id, email = user.email, at = generation;
    const sameAccount = () => !demoMode && user?.id === userId && generation === at && !$('#appRoot').hidden;
    try { window.TeacherPassword.validate(current.value, next.value, confirmation.value); }
    catch (error) {
      message.textContent = passwordError(error);
      const input = form.querySelector('#' + error.field);
      if (input) { input.setAttribute('aria-invalid', 'true'); input.focus(); }
      return;
    }
    passwordBusy = true; fields.disabled = true; form.setAttribute('aria-busy', 'true'); button.textContent = 'Đang xác minh và đổi mật khẩu…';
    try {
      await window.TeacherPassword.change({
        currentPassword:current.value, newPassword:next.value, confirmation:confirmation.value, email, userId,
        isCurrent:() => sameAccount() && form.isConnected,
        createVerifier:() => window.supabase.createClient(window.SCHOOL_AUTH_CONFIG.supabaseUrl, window.SCHOOL_AUTH_CONFIG.publishableKey, {
          auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'teacher-password-verification'}
        })
      });
      form.reset();
      if (sameAccount()) await window.schoolAppAuthHooks.finishPasswordChange(userId);
    } catch (error) {
      if (sameAccount() && form.isConnected) {
        message.textContent = passwordError(error);
        if (['invalid_credentials','current_password_mismatch','current_password_required'].includes(error?.code)) current.setAttribute('aria-invalid', 'true');
      }
    } finally {
      current.value = next.value = confirmation.value = '';
      passwordBusy = false; fields.disabled = demoMode || !user?.email || !client;
      form.removeAttribute('aria-busy'); button.textContent = 'Đổi mật khẩu';
      const visibleForm = $('#teacherPasswordForm');
      if (visibleForm) visibleForm.querySelector('fieldset').disabled = demoMode || !user?.email || !client;
    }
  }
  function demoLessonRow(item = {}) {
    const classOptions = portal.classes.map(classItem => '<option value="' + esc(classItem.id) + '"' + (item.classId === classItem.id ? ' selected' : '') + '>' + esc(classItem.name) + '</option>').join('');
    const dayOptions = dayLabels.map((label,index) => '<option value="' + (index + 1) + '"' + (Number(item.day) === index + 1 ? ' selected' : '') + '>' + esc(label) + '</option>').join('');
    return '<div class="demo-lesson-row" data-demo-lesson><label><span>Lớp</span><select name="classId" required>' + classOptions + '</select></label><label><span>Ngày</span><select name="day" required>' + dayOptions + '</select></label><label><span>Tiết</span><input name="period" type="number" min="1" max="15" value="' + esc(item.period || 1) + '" required></label><label class="demo-subject-field"><span>Môn học</span><input name="subject" type="text" value="' + esc(item.subject || '') + '" maxlength="80" required></label><label class="demo-room-field"><span>Phòng</span><input name="room" type="text" value="' + esc(item.room || '') + '" maxlength="40" placeholder="Không bắt buộc"></label><button class="btn btn-secondary demo-remove-lesson" type="button" data-demo-remove-lesson aria-label="Xóa tiết demo">Xóa</button></div>';
  }
  function openDemoEditor() {
    if (!demoMode || !portal) return;
    closeRoster();
    rosterPreviousFocus = document.activeElement;
    $('#teacherRosterRoot').innerHTML = '<div class="roster-backdrop" id="teacherDemoBackdrop"><section id="teacherRosterDialog" class="roster-dialog demo-dialog" role="dialog" aria-modal="true" aria-labelledby="teacherDemoTitle"><form id="teacherDemoForm"><div class="roster-head"><div><h2 id="teacherDemoTitle">Chỉnh sửa dữ liệu demo</h2><p>Thay đổi chỉ lưu trong trình duyệt trên thiết bị này.</p></div><button class="icon-button" type="button" data-demo-cancel aria-label="Đóng chỉnh sửa">' + icon('close') + '</button></div><div class="demo-editor-scroll"><div class="demo-form-grid"><label><span>Họ và tên giáo viên</span><input name="teacherName" type="text" maxlength="100" value="' + esc(portal.teacher.name) + '" required></label><label><span>Email mẫu</span><input name="teacherEmail" type="email" maxlength="254" value="' + esc(portal.teacher.email || '') + '"></label><label><span>Số điện thoại mẫu</span><input name="teacherPhone" type="text" maxlength="30" value="' + esc(portal.teacher.phone || '') + '"></label><label><span>Môn giảng dạy</span><input name="teacherSubjects" type="text" maxlength="160" value="' + esc((portal.teacher.subjects || []).join(', ')) + '"><small>Ngăn cách nhiều môn bằng dấu phẩy.</small></label></div><div class="demo-lessons-heading"><div><h3>Thời khóa biểu mẫu</h3><p>Đổi lớp, ngày, tiết, môn hoặc thêm và xóa tiết.</p></div><button class="btn btn-secondary" type="button" data-demo-add-lesson>+ Thêm tiết</button></div><div id="demoLessonRows" class="demo-lesson-list">' + portal.schedule.map(item => demoLessonRow(item)).join('') + '</div></div><div class="demo-editor-actions"><button class="btn btn-secondary demo-reset-button" type="button" data-demo-reset>Khôi phục dữ liệu mẫu</button><div><button class="btn btn-secondary" type="button" data-demo-cancel>Hủy</button><button class="btn btn-primary" type="submit">Lưu demo</button></div></div></form></section></div>';
    $('#appRoot').setAttribute('inert', '');
    $('#teacherDemoForm [name="teacherName"]').focus();
  }
  function saveDemoEditor(form) {
    const values = new FormData(form);
    const teacherName = String(values.get('teacherName') || '').trim();
    if (!teacherName) { form.elements.teacherName.focus(); return; }
    const lessons = [...form.querySelectorAll('[data-demo-lesson]')].map(row => ({
      classId:String(row.querySelector('[name="classId"]').value),
      day:Number(row.querySelector('[name="day"]').value),
      period:Number(row.querySelector('[name="period"]').value),
      subject:String(row.querySelector('[name="subject"]').value).trim(),
      room:String(row.querySelector('[name="room"]').value).trim()
    })).filter(item => item.subject);
    portal.teacher = {...portal.teacher,name:teacherName,email:String(values.get('teacherEmail') || '').trim(),phone:String(values.get('teacherPhone') || '').trim(),subjects:String(values.get('teacherSubjects') || '').split(',').map(item => item.trim()).filter(Boolean)};
    portal.schedule = lessons;
    portal.assignments = [...new Map(lessons.map(item => [item.classId + '|' + item.subject,{classId:item.classId,subject:item.subject,teacher:teacherName,isHomeroom:false}])).values()];
    updateSelectors(); setBrand(); render();
    const saved = saveDemoData();
    closeRoster();
    setStatus(saved ? 'Đã lưu chỉnh sửa demo trên thiết bị này.' : 'Đã đổi dữ liệu trong phiên này; trình duyệt không cho phép lưu cục bộ.', !saved);
  }
  function resetDemoData() {
    if (!demoMode) return;
    try { localStorage.removeItem(DEMO_STORAGE_KEY); } catch (error) {}
    homework.reset();
    portal = makeDemoData();
    view = 'home';
    updateSelectors(); setBrand(); render(); closeRoster();
    setStatus('Đã khôi phục dữ liệu demo mẫu.');
  }
  function birthDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    return match ? match[3] + '/' + match[2] + '/' + match[1] : 'Chưa cập nhật';
  }
  function newGradebookId() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, character => {
      const value = Math.random() * 16 | 0;
      return (character === 'x' ? value : (value & 3 | 8)).toString(16);
    });
  }
  function gradebookError(error) {
    const code = String(error?.code || '');
    if (code === 'PGRST202' || code === '42883') return 'Nhà trường cần cập nhật supabase/teacher-portal.sql để bật sổ điểm.';
    if (code === '42501' || /teacher_access|not_authorized|access_denied/i.test(error?.message || '')) return 'Tài khoản này chưa được phân công dạy môn học của lớp.';
    return 'Chưa tải hoặc lưu được sổ điểm. Kiểm tra kết nối rồi thử lại.';
  }
  function renderGradebookControls() {
    const subjectSelect = $('#teacherGradeSubject');
    if (!subjectSelect) return;
    const subjects = classSubjects(rosterClass);
    subjectSelect.innerHTML = subjects.length ? subjects.map(subject => '<option value="' + esc(subject) + '">' + esc(subject) + '</option>').join('') : '<option value="">Chưa có môn được phân công</option>';
    subjectSelect.value = rosterSubject;
    const assessmentSelect = $('#teacherGradeAssessment');
    assessmentSelect.innerHTML = '<option value="">＋ Tạo bài kiểm tra mới</option>' + gradebooks.map(book => '<option value="' + esc(book.id) + '">' + esc(book.title) + '</option>').join('');
    assessmentSelect.value = rosterAssessmentId;
    $('#teacherGradeTitle').value = rosterAssessmentTitle;
    $('#teacherGradeTitleField').hidden = !!rosterAssessmentId;
    subjectSelect.disabled = !subjects.length || gradebookSaving;
    assessmentSelect.disabled = !subjects.length || gradebookLoading || gradebookSaving;
    $('#teacherGradeTitle').disabled = gradebookSaving;
    $('#teacherGradeSave').disabled = !subjects.length || gradebookLoading || gradebookSaving;
    $('#teacherGradeSave').textContent = gradebookSaving ? 'Đang lưu…' : 'Lưu điểm';
    const message = $('#teacherGradeMessage');
    message.textContent = gradebookLoading ? 'Đang tải bài kiểm tra…' : gradebookMessage;
    message.dataset.error = String(gradebookMessageError);
  }
  async function loadGradebooks() {
    if (!rosterClass || !rosterSubject) return;
    const classId = rosterClass, subject = rosterSubject;
    gradebookLoading = true; gradebookMessage = ''; gradebookMessageError = false;
    renderGradebookControls();
    if (demoMode) {
      gradebooks = (portal?.gradebooks || []).filter(book => book.classId === classId && book.subject === subject && (!book.year || book.year === portal.current));
      gradebookLoading = false;
      const first = gradebooks[0]; rosterAssessmentId = first?.id || ''; rosterAssessmentTitle = first?.title || ''; rosterScores = {...(first?.scores || {})};
      renderGradebookControls(); renderRosterRows();
      return;
    }
    try {
      const at = generation, sequence = operation;
      const rows = await rpc('list_teacher_gradebooks', {p_owner_id:selectedSchool,p_year:portal.current,p_class_id:classId,p_subject:subject}, at, sequence);
      if (!stillActive(at, sequence) || rosterClass !== classId || rosterSubject !== subject) return;
      if (!Array.isArray(rows)) throw new Error('invalid_gradebooks');
      gradebooks = rows.filter(book => book && typeof book.id === 'string' && typeof book.title === 'string' && book.scores && typeof book.scores === 'object');
      const first = gradebooks[0]; rosterAssessmentId = first?.id || ''; rosterAssessmentTitle = first?.title || ''; rosterScores = {...(first?.scores || {})};
    } catch (error) {
      if (rosterClass !== classId || rosterSubject !== subject) return;
      gradebooks = []; rosterAssessmentId = ''; rosterAssessmentTitle = ''; rosterScores = {};
      gradebookMessage = gradebookError(error); gradebookMessageError = true;
    } finally {
      if (rosterClass === classId && rosterSubject === subject) {
        gradebookLoading = false; renderGradebookControls(); renderRosterRows();
      }
    }
  }
  function selectGradeAssessment(id) {
    rosterAssessmentId = id;
    const selected = gradebooks.find(book => book.id === id);
    rosterAssessmentTitle = selected?.title || '';
    rosterScores = {...(selected?.scores || {})};
    gradebookMessage = ''; gradebookMessageError = false;
    renderGradebookControls(); renderRosterRows();
  }
  async function saveGradebook() {
    if (!rosterClass || !rosterSubject || gradebookSaving || gradebookLoading) return;
    const title = String(rosterAssessmentId ? gradebooks.find(book => book.id === rosterAssessmentId)?.title || '' : rosterAssessmentTitle).trim();
    if (!title) {
      gradebookMessage = 'Nhập tên bài kiểm tra trước khi lưu.'; gradebookMessageError = true; renderGradebookControls(); $('#teacherGradeTitle').focus(); return;
    }
    const scores = {};
    for (const student of rosterFor(rosterClass)) {
      const raw = rosterScores[student.id];
      if (raw === undefined || raw === null || String(raw).trim() === '') { scores[student.id] = null; continue; }
      const score = Number(String(raw).trim().replace(',', '.'));
      if (!Number.isFinite(score) || score < 0 || score > 10 || !Number.isInteger(score * 10)) {
        gradebookMessage = 'Điểm phải từ 0 đến 10, tối đa một chữ số thập phân.'; gradebookMessageError = true; renderGradebookControls();
        $('[data-teacher-score="' + CSS.escape(student.id) + '"]')?.focus(); return;
      }
      scores[student.id] = score;
    }
    const assessmentId = rosterAssessmentId || newGradebookId();
    gradebookSaving = true; gradebookMessage = ''; gradebookMessageError = false; renderGradebookControls();
    try {
      const book = {id:assessmentId,classId:rosterClass,subject:rosterSubject,year:portal.current,title,scores};
      if (demoMode) {
        portal.gradebooks = Array.isArray(portal.gradebooks) ? portal.gradebooks : [];
        const index = portal.gradebooks.findIndex(item => item.id === assessmentId);
        if (index < 0) portal.gradebooks.push(book); else portal.gradebooks[index] = book;
        if (!saveDemoData()) throw new Error('local_storage_unavailable');
      } else {
        const at = generation, sequence = operation;
        await rpc('save_teacher_gradebook', {p_owner_id:selectedSchool,p_year:portal.current,p_class_id:rosterClass,p_subject:rosterSubject,p_assessment_id:assessmentId,p_title:title,p_scores:scores}, at, sequence);
        if (!stillActive(at, sequence)) return;
      }
      const index = gradebooks.findIndex(item => item.id === assessmentId);
      if (index < 0) gradebooks.unshift(book); else gradebooks[index] = book;
      rosterAssessmentId = assessmentId; rosterAssessmentTitle = title; rosterScores = {...scores};
      gradebookMessage = demoMode ? 'Đã lưu điểm trong bản demo trên thiết bị này.' : 'Đã lưu điểm.';
      gradebookMessageError = false;
    } catch (error) {
      gradebookMessage = demoMode ? 'Trình duyệt không cho phép lưu dữ liệu demo.' : gradebookError(error);
      gradebookMessageError = true;
    } finally {
      gradebookSaving = false; renderGradebookControls(); renderRosterRows();
    }
  }
  function openRoster(id, subject = '') {
    const item = classById(id); if (!item) return;
    rosterPreviousFocus = document.activeElement; rosterClass = id; rosterSearch = '';
    const subjects = classSubjects(id);
    rosterSubject = subjects.includes(subject) ? subject : subjects[0] || ''; rosterAssessmentId = ''; rosterAssessmentTitle = ''; rosterScores = {}; gradebooks = []; gradebookLoading = false; gradebookSaving = false; gradebookMessage = ''; gradebookMessageError = false;
    $('#teacherRosterRoot').innerHTML = '<div class="roster-backdrop"><section id="teacherRosterDialog" class="roster-dialog" role="dialog" aria-modal="true" aria-labelledby="teacherRosterTitle"><div class="roster-head"><div><h2 id="teacherRosterTitle">Sổ điểm lớp ' + esc(item.name) + '</h2><p>' + esc(yearLabel(portal.current)) + ' · ' + (homeroom(item) ? 'Lớp chủ nhiệm' : 'Lớp giảng dạy') + '</p></div><button class="icon-button" id="teacherRosterClose" type="button" aria-label="Đóng sổ điểm">' + icon('close') + '</button></div><div class="roster-body"><div class="grade-controls"><label>Học phần / môn học<select id="teacherGradeSubject"></select></label><label>Bài kiểm tra<select id="teacherGradeAssessment"><option value="">＋ Tạo bài kiểm tra mới</option></select></label><label id="teacherGradeTitleField">Tên bài kiểm tra<input id="teacherGradeTitle" type="text" maxlength="100" placeholder="Ví dụ: Kiểm tra giữa kỳ"></label></div><div class="roster-toolbar"><label class="sr-only" for="teacherStudentSearch">Tìm học sinh theo họ tên</label><input id="teacherStudentSearch" type="search" placeholder="Tìm học sinh theo họ tên…" autocomplete="off"><span id="teacherRosterCount"></span></div><div class="roster-scroll"><table class="roster-table"><thead><tr><th scope="col">STT</th><th scope="col">Họ và tên</th><th scope="col">Ngày sinh</th><th scope="col">Điểm (0–10)</th></tr></thead><tbody id="teacherRosterRows"></tbody></table></div></div><div class="roster-footer"><div class="roster-feedback"><span>Nhập điểm từ 0 đến 10. Bài kiểm tra được lưu riêng theo lớp, môn và năm học.</span><div id="teacherGradeMessage" class="grade-message" role="status" aria-live="polite"></div></div><button class="btn btn-primary" id="teacherGradeSave" type="button">Lưu điểm</button></div></section></div>';
    $('#appRoot').setAttribute('inert', '');
    renderGradebookControls(); renderRosterRows(); $('#teacherRosterClose').focus({preventScroll:true});
    if (rosterSubject) loadGradebooks();
  }
  function renderRosterRows() {
    if (!rosterClass || !$('#teacherRosterRows')) return;
    const all = rosterFor(rosterClass).slice().sort((a,b) => String(a.fullName).localeCompare(String(b.fullName), 'vi'));
    const students = all.filter(student => fold(student.fullName).includes(fold(rosterSearch)));
    $('#teacherRosterCount').textContent = students.length + ' / ' + all.length + ' học sinh';
    $('#teacherRosterRows').innerHTML = students.length ? students.map((student,index) => '<tr><td>' + (index + 1) + '</td><td>' + esc(student.fullName) + (student.isSample === true ? ' <span class="badge gold">Mẫu</span>' : '') + '</td><td>' + esc(birthDate(student.birthDate)) + '</td><td><input class="grade-score" type="number" min="0" max="10" step="0.1" inputmode="decimal" data-teacher-score="' + esc(student.id) + '" aria-label="Điểm của ' + esc(student.fullName) + '" value="' + esc(rosterScores[student.id] ?? '') + '"' + (!rosterSubject || gradebookLoading || gradebookSaving ? ' disabled' : '') + '></td></tr>').join('') : '<tr><td colspan="4"><div class="empty">' + esc(rosterSearch ? 'Không tìm thấy học sinh phù hợp.' : 'Lớp chưa có hồ sơ học sinh.') + '</div></td></tr>';
  }
  function closeRoster() {
    const previous = rosterPreviousFocus;
    rosterClass = ''; rosterSearch = ''; rosterPreviousFocus = null; rosterSubject = ''; rosterAssessmentId = ''; rosterAssessmentTitle = ''; rosterScores = {}; gradebooks = []; gradebookLoading = false; gradebookSaving = false; gradebookMessage = ''; gradebookMessageError = false;
    $('#teacherRosterRoot').replaceChildren();
    if (!$('#appRoot').hidden) $('#appRoot').removeAttribute('inert');
    if (previous?.isConnected && !$('#appRoot').hidden) previous.focus({preventScroll:true});
  }
  function setMenu(open) {
    $('#teacherSidebar').classList.toggle('open', open);
    $('#teacherBackdrop').hidden = !open;
    $('#teacherMenu').setAttribute('aria-expanded', String(open));
  }
  window.schoolAppAuthHooks = {
    authStorageKey: 'thpt-teacher-auth-v1',
    enterDemo() {
      cancelRequests(); ++generation; ++operation;
      homework.reset();
      demoMode = true; user = {id:'demo-user',email:'giaovien.demo@example.test'}; client = null;
      schools = [{owner_id:'demo-school',school:{name:'THPT Lê Quý Đôn'}}]; selectedSchool = 'demo-school';
      portal = makeDemoData(); failure = ''; view = 'home'; loading = false;
      if (poll) clearInterval(poll); poll = null;
      closeRoster(); setMenu(false);
      const screen = $('#authScreen'), app = $('#appRoot');
      screen.hidden = true; screen.setAttribute('inert', ''); screen.setAttribute('aria-hidden', 'true');
      app.hidden = false; app.removeAttribute('inert'); app.setAttribute('aria-hidden', 'false');
      updateSelectors(); setBrand(); setLoading(false); render();
      setStatus('BẢN DEMO · dữ liệu mẫu, chỉnh sửa chỉ lưu trên thiết bị này.');
    },
    async prepare(nextUser, nextClient) {
      cancelRequests(); ++generation; ++operation;
      homework.reset();
      demoMode = false; user = nextUser; client = nextClient; schools = []; selectedSchool = ''; portal = null; failure = ''; view = 'home';
      const at = generation, sequence = operation;
      try {
        const rows = await rpc('list_teacher_schools', {}, at, sequence);
        if (!Array.isArray(rows)) throw new Error('invalid_schools');
        schools = rows.filter(school => typeof school.owner_id === 'string' && school.school);
        selectedSchool = schools[0]?.owner_id || '';
        if (selectedSchool) portal = normalizePortal(await rpc('get_teacher_portal', {p_owner_id:selectedSchool,p_year:null}, at, sequence));
        if (!stillActive(at, sequence)) throw stopped();
      } catch (error) {
        if (!stillActive(at, sequence)) throw error;
        throw new Error(messageFor(error));
      }
    },
    unlock() {
      demoMode = false;
      updateSelectors(); setBrand(); setLoading(false); render(); startPolling();
      setStatus(portal ? 'Dữ liệu được cập nhật từ nhà trường.' : 'Chưa có trường học được liên kết với tài khoản.');
    },
    lock() {
      ++generation; ++operation; cancelRequests();
      if (poll) clearInterval(poll); poll = null;
      homework.reset();
      demoMode = false; user = null; client = null; schools = []; portal = null; selectedSchool = ''; failure = ''; loading = false;
      closeRoster(); setMenu(false); $('#teacherPage').replaceChildren();
      updateSelectors(); setBrand(); setStatus('Đang tải dữ liệu…');
    }
  };
  $('#teacherMenu').addEventListener('click', () => setMenu(!$('#teacherSidebar').classList.contains('open')));
  $('#teacherBackdrop').addEventListener('click', () => setMenu(false));
  $('#teacherRefresh').addEventListener('click', () => refresh());
  $('#teacherDemoEdit').addEventListener('click', openDemoEditor);
  $('#teacherSchool').addEventListener('change', event => { closeRoster(); refresh({owner:event.target.value,year:null}); });
  $('#teacherYear').addEventListener('change', event => {
    closeRoster();
    if (demoMode && portal) { portal.current = event.target.value; saveDemoData(); updateSelectors(); render(); setStatus('BẢN DEMO · đang xem năm học ' + yearLabel(portal.current) + '.'); return; }
    refresh({year:event.target.value});
  });
  document.addEventListener('click', event => {
    homework.click(event);
    if (event.target.closest('[data-demo-cancel]') || event.target.id === 'teacherDemoBackdrop') closeRoster();
    if (event.target.closest('[data-demo-add-lesson]') && demoMode) {
      const first = portal?.classes[0];
      $('#demoLessonRows')?.insertAdjacentHTML('beforeend', demoLessonRow({classId:first?.id,day:1,period:1,subject:'',room:''}));
      $('#demoLessonRows [data-demo-lesson]:last-child [name="subject"]')?.focus();
    }
    if (event.target.closest('[data-demo-remove-lesson]')) event.target.closest('[data-demo-lesson]')?.remove();
    if (event.target.closest('[data-demo-reset]')) resetDemoData();
    const navigation = event.target.closest('[data-teacher-view]');
    if (navigation && user) { view = navigation.dataset.teacherView; setMenu(false); render(); if (view === 'homework' && portal) homework.activate(); }
    const roster = event.target.closest('[data-teacher-roster]'); if (roster) openRoster(roster.dataset.teacherRoster);
    const assessment = event.target.closest('[data-teacher-assessment]'); if (assessment) openRoster(assessment.dataset.teacherAssessment, assessment.dataset.teacherSubject);
    if (event.target.closest('#teacherRosterClose') || event.target.classList.contains('roster-backdrop')) closeRoster();
    if (event.target.closest('#teacherGradeSave')) saveGradebook();
    if (event.target.closest('[data-teacher-retry]')) refresh();
  });
  document.addEventListener('submit', event => { if (event.target.id === 'teacherHomeworkForm') { event.preventDefault(); homework.save(); } if (event.target.id === 'teacherDemoForm') { event.preventDefault(); saveDemoEditor(event.target); } if (event.target.id === 'teacherPasswordForm') { event.preventDefault(); changeTeacherPassword(event.target); } });
  document.addEventListener('change', event => {
    homework.change(event);
    if (event.target.id === 'teacherGradeSubject') {
      rosterSubject = event.target.value; rosterAssessmentId = ''; rosterAssessmentTitle = ''; rosterScores = {}; gradebooks = [];
      gradebookMessage = ''; gradebookMessageError = false; renderGradebookControls(); renderRosterRows();
      if (rosterSubject) loadGradebooks();
    }
    if (event.target.id === 'teacherGradeAssessment') selectGradeAssessment(event.target.value);
  });
  document.addEventListener('input', event => {
    homework.input(event);
    if (event.target.id === 'teacherStudentSearch') { rosterSearch = event.target.value; renderRosterRows(); }
    if (event.target.id === 'teacherGradeTitle') rosterAssessmentTitle = event.target.value;
    if (event.target.matches('[data-teacher-score]')) {
      rosterScores[event.target.dataset.teacherScore] = event.target.value;
      if (gradebookMessage && !gradebookMessageError) { gradebookMessage = ''; renderGradebookControls(); }
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') { closeRoster(); setMenu(false); }
    const dialog = $('#teacherRosterDialog');
    if (event.key === 'Tab' && dialog) {
      const fields = [...dialog.querySelectorAll('button,input,a[href],select')].filter(field => !field.disabled), first = fields[0], last = fields[fields.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  });
  window.addEventListener('focus', () => { if (user && !loading && !document.hidden && !demoMode) refresh(); });
})();

