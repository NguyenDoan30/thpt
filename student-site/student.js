(function(){
  'use strict';
  const $ = selector => document.querySelector(selector);
  const menuButton = $('#studentMenuButton');
  const sidebar = $('#studentSidebar');
  const menuClose = $('#studentMenuClose');
  const menuBackdrop = $('#studentMenuBackdrop');
  const studentMain = $('#studentMain');
  const studentNav = $('.student-nav');
  const loginButton = $('#loginButton');
  const loginError = $('#loginError');
  const compactLayout = window.matchMedia('(max-width: 960px)');
  const weekdays = ['Thứ Hai','Thứ Ba','Thứ Tư','Thứ Năm','Thứ Sáu','Thứ Bảy'];
  const demoYears = ['2028-2029','2027-2028','2026-2027'];
  const authUnavailable = 'Chưa kết nối được dịch vụ đăng nhập. Thử lại hoặc chọn “Xem bản demo”.';
  let authReady = null, authAttempt = 0;
  let client = null, session = null, schools = [], ownerId = '', portal = null;
  let selectedYear = '', activeView = 'home', demoMode = false, requestNo = 0;
  let passwordBusy = false;
  const preferenceKey = 'student-portal.preferences.v1';
  const defaultPreferences = {theme:'system',textSize:'standard',reduceMotion:false};
  const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
  let preferences = readPreferences();

  function readPreferences(){
    try{
      const saved=JSON.parse(localStorage.getItem(preferenceKey));
      return {
        theme:['system','light','dark'].includes(saved?.theme)?saved.theme:defaultPreferences.theme,
        textSize:['standard','large','extra-large'].includes(saved?.textSize)?saved.textSize:defaultPreferences.textSize,
        reduceMotion:saved?.reduceMotion===true
      };
    }catch(error){return {...defaultPreferences}}
  }
  function applyPreferences(){
    const root=document.documentElement;
    root.dataset.theme=preferences.theme==='system'?(systemTheme.matches?'dark':'light'):preferences.theme;
    root.dataset.textSize=preferences.textSize;
    root.dataset.reduceMotion=String(preferences.reduceMotion);
  }
  function savePreferences(reset=false){
    applyPreferences();
    const status=$('#preferencesStatus');
    try{
      if(reset)localStorage.removeItem(preferenceKey);
      else localStorage.setItem(preferenceKey,JSON.stringify(preferences));
      if(status)status.textContent=reset?'Đã khôi phục cài đặt mặc định.':'Đã lưu cài đặt trên trình duyệt này.';
    }catch(error){
      if(status)status.textContent='Đã áp dụng cho lần mở này. Trình duyệt không cho phép lưu cài đặt.';
    }
  }
  applyPreferences();
  systemTheme.addEventListener('change',()=>{if(preferences.theme==='system')applyPreferences()});

  function esc(value){
    return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  }
  function notify(message, isError){
    const node = $('#portalNotice');
    node.textContent = message;
    node.classList.toggle('error', Boolean(isError));
    node.hidden = false;
  }
  function hideNotice(){const node=$('#portalNotice');node.hidden=true;node.textContent='';node.classList.remove('error')}
  function yearLabel(value){
    const parts=String(value||'').split('-');
    return parts.length===2 ? 'Năm học '+parts[0]+' – '+parts[1] : String(value||'');
  }
  function showYearOptions(years){
    const select=$('#yearSelect');
    select.innerHTML=years.map(year=>'<option value="'+esc(year)+'">'+esc(yearLabel(year))+'</option>').join('');
    select.value=selectedYear;
    select.disabled=!years.length;
  }
  function dateLabel(value){
    const parts=String(value||'').split('-');
    return parts.length===3 ? parts[2]+'/'+parts[1]+'/'+parts[0] : 'Chưa có hạn nộp';
  }
  function sizeLabel(value){
    const n=Number(value)||0;
    if(n<1024)return n+' B';
    if(n<1048576)return (n/1024).toFixed(n<10240?1:0)+' KB';
    return (n/1048576).toFixed(1)+' MB';
  }
  function safeHttpUrl(value){
    try{const url=new URL(String(value||''));return url.protocol==='https:'||url.protocol==='http:'?url.href:''}catch(error){return ''}
  }
  function currentSchool(){return schools.find(item=>item.owner_id===ownerId)||null}
  function setMenu(open, restoreFocus = true){
    if(!sidebar)return;
    const wasOpen=sidebar.classList.contains('open');
    const focusWasInSidebar=sidebar.contains(document.activeElement);
    open=open&&compactLayout.matches;
    sidebar.classList.toggle('open',open);
    sidebar.inert=compactLayout.matches&&!open;
    menuButton.setAttribute('aria-expanded',String(open));
    menuBackdrop.hidden=!open;
    studentMain.inert=open;
    document.body.classList.toggle('student-menu-open',open);
    if(open){
      sidebar.setAttribute('role','dialog');
      sidebar.setAttribute('aria-modal','true');
      menuClose.focus();
    }else{
      sidebar.removeAttribute('role');
      sidebar.removeAttribute('aria-modal');
      if(restoreFocus&&(wasOpen||(compactLayout.matches&&focusWasInSidebar))){
        const currentTab=studentNav.hidden?null:studentNav.querySelector('[aria-current="true"]');
        const target=compactLayout.matches?menuButton:(currentTab||$('#signOutButton'));
        target.focus();
      }
    }
  }
  function showLogin(message){
    authAttempt++;
    setMenu(false,false);
    demoMode=false;portal=null;session=null;
    activeView='home';
    $('#viewContent').replaceChildren();
    $('#portalApp').hidden=true;$('#loginScreen').hidden=false;
    loginError.textContent=message||'';
    $('#loginSuccess').hidden=true;
    $('#loginSuccess').textContent='';
    if(sidebar){
      $('#schoolName').textContent='Cổng học sinh';
      $('#studentAccountName').textContent='Học sinh';
      $('#studentAccountAvatar').textContent='HS';
      $('#studentBreadcrumb').textContent='Tổng quan';
    }
  }
  function showWorkspace(){
    $('#loginScreen').hidden=true;$('#portalApp').hidden=false;
    $('#demoBanner').hidden=!demoMode;
    if(sidebar)$('#studentDemoNote').hidden=!demoMode;
  }
  function showLoading(message){
    $('#studentWorkspace').hidden=true;
    if(sidebar){
      studentNav.hidden=true;
      $('#studentNavLabel').hidden=true;
    }
    notify(message,false);
  }
  function errorMessage(error){
    const code=String(error&&error.message||error&&error.code||'');
    if(code.includes('student_profile_missing_or_ambiguous'))return 'Email này đang gắn với nhiều hồ sơ hoặc hồ sơ chưa đầy đủ. Nhà trường cần kiểm tra email và lớp của bạn.';
    if(code.includes('student_year_access_denied'))return 'Bạn chưa có hồ sơ học tập trong năm học này.';
    if(code.includes('student_access_denied')||code.includes('student_profile')||code.includes('student_class'))return 'Email đăng nhập chưa được gắn với hồ sơ học sinh. Hãy liên hệ nhà trường để cập nhật email trong hồ sơ.';
    if(code.includes('confirmed_student_account_required'))return 'Tài khoản cần được xác nhận email trước khi sử dụng cổng học sinh.';
    if(code.includes('Failed to fetch')||code.includes('Network'))return 'Không kết nối được máy chủ. Kiểm tra Internet rồi thử lại.';
    return 'Chưa tải được dữ liệu. Hãy làm mới trang hoặc liên hệ nhà trường.';
  }
  async function rpc(name,args){
    if(!client||!session)throw new Error('authentication_required');
    const result=await client.rpc(name,args);
    if(result.error)throw result.error;
    return result.data;
  }
  async function loadSchools(preferredOwner){
    if(demoMode||!session)return;
    const ticket=++requestNo;
    showWorkspace();
    showLoading('Đang tìm hồ sơ học sinh…');
    showYearOptions([]);
    try{
      const rows=await rpc('list_student_schools',{});
      if(ticket!==requestNo)return;
      schools=Array.isArray(rows)?rows.filter(row=>row&&typeof row.owner_id==='string'&&Array.isArray(row.years)&&row.years.length): [];
      if(!schools.length){
        ownerId='';portal=null;
        $('#schoolPickerWrap').hidden=true;
        $('#schoolName').textContent='Cổng học sinh';
        notify('Chưa có năm học nào để hiển thị cho tài khoản này. Hãy liên hệ nhà trường để kiểm tra hồ sơ học sinh.',true);
        $('#viewContent').innerHTML='';
        return;
      }
      ownerId=schools.some(row=>row.owner_id===preferredOwner)?preferredOwner:schools[0].owner_id;
      const selected=currentSchool();
      selectedYear=selected.years[0];
      $('#schoolPickerWrap').hidden=schools.length<2;
      $('#schoolSelect').innerHTML=schools.map(row=>'<option value="'+esc(row.owner_id)+'">'+esc(row.school&&row.school.name||'Trường học')+'</option>').join('');
      $('#schoolSelect').value=ownerId;
      $('#schoolName').textContent=selected.school&&selected.school.name||'Cổng học sinh';
      await loadPortal(ownerId,selectedYear,ticket);
    }catch(error){
      if(ticket!==requestNo)return;
      notify(errorMessage(error),true);
      $('#viewContent').innerHTML='';
    }
  }
  async function loadPortal(owner,year,parentTicket){
    if(demoMode)return;
    const ticket=parentTicket||++requestNo;
    ownerId=owner;selectedYear=year;
    const school=currentSchool();
    showLoading('Đang tải lịch học và bài tập…');
    try{
      for(let targetYear=year;targetYear;targetYear=school.years[0]){
        const data=await rpc('get_student_portal',{p_owner_id:owner,p_year:targetYear});
        if(ticket!==requestNo)return;
        if(!data||!data.student||!data.class)throw new Error('invalid_student_portal');
        if(data.class.status!=='Đã tốt nghiệp'){
          selectedYear=targetYear;
          portal={...data,years:(data.years||school.years).filter(availableYear=>school.years.includes(availableYear))};
          renderPortal();
          return;
        }
        // Older servers still list school-year copies of archived rosters.
        school.years=school.years.filter(availableYear=>availableYear!==targetYear);
      }
      selectedYear='';portal=null;
      showYearOptions([]);
      notify('Hồ sơ đã tốt nghiệp. Chưa có dữ liệu các năm đã học để hiển thị.',false);
    }catch(error){
      if(ticket!==requestNo)return;
      portal=null;
      $('#viewContent').innerHTML='';
      notify(errorMessage(error),true);
    }
  }
  function renderPortal(){
    if(!portal)return;
    showWorkspace();hideNotice();
    $('#studentWorkspace').hidden=false;
    const fullName=String(portal.student.fullName||'').trim();
    $('#schoolName').textContent=portal.school&&portal.school.name||'Cổng học sinh';
    $('#studentName').textContent=fullName||'bạn';
    $('#studentClass').textContent=(portal.class.name||'Lớp chưa rõ')+(portal.class.grade?' · '+portal.class.grade:'');
    selectedYear=portal.current||selectedYear;
    $('#welcomeYear').textContent=yearLabel(selectedYear);
    showYearOptions(portal.years||[]);
    if(sidebar){
      $('#studentWelcome').hidden=activeView!=='home';
      $('#studentNavLabel').hidden=false;
      studentNav.hidden=false;
      $('#studentAccountName').textContent=fullName||'Học sinh';
      $('#studentAccountAvatar').textContent=fullName?fullName.split(/\s+/).slice(-2).map(name=>name[0].toLocaleUpperCase('vi')).join(''):'HS';
    }
    studentNav.querySelectorAll('.nav-tab').forEach(button=>{
      const active=button.dataset.view===activeView;
      button.classList.toggle('active',active);
      button.setAttribute('aria-current',String(active));
      if(active&&sidebar)$('#studentBreadcrumb').textContent=button.textContent.trim();
    });
    $('#viewContent').innerHTML=renderView();
  }
  function selectView(view, focusContent){
    activeView=view;
    renderPortal();
    if(focusContent){
      const title=$(sidebar&&view==='home'?'#studentWelcome h1':'#viewContent h2');
      title.tabIndex=-1;
      title.focus({preventScroll:true});
    }
    window.scrollTo(0,0);
  }
  function heading(title,copy,tag){
    return '<div class="view-heading"><div><h2>'+esc(title)+'</h2><p>'+esc(copy)+'</p></div>'+(tag?'<span class="pill">'+esc(tag)+'</span>':'')+'</div>';
  }
  function lessonCount(){return Array.isArray(portal.schedule)?portal.schedule.length:0}
  function homeworkItems(type){
    return (Array.isArray(portal.homework)?portal.homework:[]).filter(item=>!type||item.type===type);
  }
  function statCard(label,value,note,icon,tone=''){
    return '<article class="stat-card"><div class="stat-top"><div class="stat-label">'+esc(label)+'</div><span class="stat-icon '+tone+'"><svg aria-hidden="true"><use href="#i-'+icon+'"/></svg></span></div><div class="stat-value">'+esc(value)+'</div><div class="stat-note">'+esc(note)+'</div></article>';
  }
  function scheduleTable(){
    const lessons=Array.isArray(portal.schedule)?portal.schedule:[];
    let out='<div class="schedule-wrap"><table class="schedule-table"><thead><tr><th>Tiết</th>'+weekdays.map(day=>'<th>'+esc(day)+'</th>').join('')+'</tr></thead><tbody>';
    for(let period=1;period<=5;period++){
      out+='<tr><td>Tiết '+period+'</td>';
      for(let day=1;day<=6;day++){
        const item=lessons.find(entry=>Number(entry.day)===day&&Number(entry.period)===period);
        out+=item?'<td class="schedule-cell filled"><strong>'+esc(item.subject||'Tiết học')+'</strong><span>'+esc(item.teacher||'')+(item.room?' · '+esc(item.room):'')+'</span></td>':'<td class="empty-cell">—</td>';
      }
      out+='</tr>';
    }
    return out+'</tbody></table></div>';
  }
  function schedulePanel(compact){
    return '<section class="surface"><div class="surface-head"><h3>Thời khóa biểu trong tuần</h3><span class="pill">'+lessonCount()+' tiết</span></div>'+scheduleTable()+'</section>';
  }
  function attachmentMarkup(item){
    const files=Array.isArray(item.attachments)?item.attachments:[];
    if(!files.length)return '<p class="homework-meta">Chưa có tệp đính kèm.</p>';
    return '<div class="file-list">'+files.map(file=>'<button class="file-link" type="button" data-action="download" data-path="'+esc(file.path)+'" data-name="'+esc(file.name||'Tệp đính kèm')+'">↧ '+esc(file.name||'Tệp đính kèm')+' <span class="file-size">'+esc(sizeLabel(file.size))+'</span></button>').join('')+'</div>';
  }
  function homeworkCard(item){
    const isTest=item.type==='online_test',url=safeHttpUrl(item.resourceUrl);
    return '<article class="homework-card"><div class="homework-top"><div><span class="tag '+(isTest?'test':'')+'">'+(isTest?'BÀI KIỂM TRA ONLINE':'BÀI TẬP')+'</span><h3>'+esc(item.title||'Bài học')+'</h3><div class="homework-meta">'+esc(item.subject||'')+' · Hạn nộp: '+esc(dateLabel(item.dueDate))+'</div></div></div>'+(item.instructions?'<p class="homework-body">'+esc(item.instructions)+'</p>':'')+attachmentMarkup(item)+(url?'<div class="homework-actions"><a class="resource-link" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+(isTest?'Mở bài kiểm tra online':'Mở tài liệu/link')+' ↗</a></div>':'')+'</article>';
  }
  function homeworkPanel(items,emptyTitle,emptyCopy){
    if(!items.length)return '<div class="empty-state"><strong>'+esc(emptyTitle)+'</strong>'+esc(emptyCopy)+'</div>';
    return '<div class="homework-list">'+items.map(homeworkCard).join('')+'</div>';
  }
  function gradesPanel(){
    const grades=Array.isArray(portal.grades)?portal.grades:[];
    if(!grades.length)return '<div class="empty-state"><strong>Chưa có điểm được công bố</strong>Điểm sẽ xuất hiện tại đây khi giáo viên nhập và lưu sổ điểm.</div>';
    const rows=grades.map(item=>'<tr><td>'+esc(item.subject||'')+'</td><td>'+esc(item.title||'Đánh giá')+'</td><td class="grade-score">'+(item.score==null?'Chưa nhập':esc(Number(item.score).toLocaleString('vi-VN',{maximumFractionDigits:1})))+'</td><td>'+esc(dateLabel(String(item.updatedAt||'').slice(0,10)))+'</td></tr>').join('');
    return '<section class="surface"><div class="schedule-wrap"><table class="grade-table"><thead><tr><th>Môn học</th><th>Bài đánh giá</th><th>Điểm</th><th>Cập nhật</th></tr></thead><tbody>'+rows+'</tbody></table></div></section>';
  }
  function profilePanel(){
    const fullName=String(portal.student.fullName||'Học sinh').trim();
    const initials=fullName.split(/\s+/).slice(-2).map(name=>name[0]||'').join('').toLocaleUpperCase('vi');
    const email=demoMode?'Chưa có email trong bản demo':session?.user?.email||'Chưa có thông tin';
    const details=[
      ['Email đăng nhập',email],
      ['Trường học',portal.school?.name||'Chưa có thông tin'],
      ['Lớp học',(portal.class.name||'Chưa có thông tin')+(portal.class.grade?' · '+portal.class.grade:'')],
      ['Năm học',yearLabel(selectedYear)],
      ['Giáo viên chủ nhiệm',portal.class.teacher||'Chưa có thông tin'],
      ['Tài khoản',demoMode?'Hồ sơ dùng thử':'Học sinh']
    ];
    const options=(items,value)=>items.map(([key,label])=>'<option value="'+key+'"'+(key===value?' selected':'')+'>'+label+'</option>').join('');
    return heading('Trang cá nhân','Thông tin của bạn và cách bạn muốn sử dụng cổng học sinh.')+
      '<div class="profile-layout"><section class="surface profile-card" aria-labelledby="profileInfoTitle">'+
        '<div class="surface-head"><h3 id="profileInfoTitle">Thông tin cá nhân</h3></div>'+
        '<div class="profile-identity"><div class="profile-avatar" aria-hidden="true">'+esc(initials)+'</div><div><h4>'+esc(fullName)+'</h4><span class="pill">'+(demoMode?'Hồ sơ mẫu':'Học sinh')+'</span></div></div>'+
        '<dl class="profile-details">'+details.map(([label,value])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>'+
        '<p class="profile-note">'+(demoMode?'Bạn đang xem thông tin giả lập để trải nghiệm cổng học sinh.':'Thông tin do nhà trường quản lý. Nếu cần cập nhật, hãy liên hệ giáo viên chủ nhiệm.')+'</p></section>'+
      '<section class="surface preferences-card" aria-labelledby="preferencesTitle">'+
        '<div class="surface-head"><h3 id="preferencesTitle">Cài đặt web</h3></div>'+
        '<p class="settings-intro">Tùy chỉnh giao diện cho bạn. Cài đặt được lưu riêng trên trình duyệt này.</p>'+
        '<div class="setting-row"><div><label for="themePreference">Giao diện</label><p id="themeHelp">Chọn chế độ sáng, tối hoặc theo thiết bị.</p></div><select id="themePreference" data-preference="theme" aria-describedby="themeHelp">'+options([['system','Theo thiết bị'],['light','Sáng'],['dark','Tối']],preferences.theme)+'</select></div>'+
        '<div class="setting-row"><div><label for="textSizePreference">Cỡ chữ</label><p id="textSizeHelp">Điều chỉnh chữ trên toàn bộ cổng học sinh.</p></div><select id="textSizePreference" data-preference="textSize" aria-describedby="textSizeHelp">'+options([['standard','Tiêu chuẩn'],['large','Lớn'],['extra-large','Rất lớn']],preferences.textSize)+'</select></div>'+
        '<div class="setting-row"><div><label for="motionPreference">Giảm chuyển động</label><p id="motionHelp">Hạn chế hiệu ứng khi mở menu. Luôn tôn trọng cài đặt giảm chuyển động của thiết bị.</p></div><input id="motionPreference" class="setting-checkbox" type="checkbox" data-preference="reduceMotion" aria-describedby="motionHelp"'+(preferences.reduceMotion?' checked':'')+'></div>'+
        '<div class="settings-footer"><button class="button button-secondary" type="button" data-action="reset-preferences">Khôi phục mặc định</button><p id="preferencesStatus" class="settings-status" role="status" aria-live="polite"></p></div>'+
      '</section>'+passwordPanel()+'</div>';
  }
  function passwordPanel(){
    const disabled=demoMode||!session?.user?.email;
    return '<section class="surface password-card" aria-labelledby="passwordTitle">'+
      '<div class="surface-head"><h3 id="passwordTitle">Đổi mật khẩu</h3></div>'+
      '<p id="passwordHelp" class="settings-intro">'+(disabled?'Đăng nhập bằng tài khoản thật để đổi mật khẩu. Bản demo không có mật khẩu.':'Nhập đúng mật khẩu cũ và xác nhận mật khẩu mới hai lần. Sau khi đổi, bạn sẽ đăng nhập lại bằng mật khẩu mới.')+'</p>'+
      '<form id="changePasswordForm" class="password-form" aria-describedby="passwordHelp" novalidate>'+
        '<fieldset'+(disabled||passwordBusy?' disabled':'')+'><legend class="sr-only">Thông tin đổi mật khẩu</legend>'+
          '<label for="currentPassword">Mật khẩu cũ</label><input id="currentPassword" name="currentPassword" type="password" autocomplete="current-password" required aria-describedby="passwordMessage">'+
          '<label for="newPassword">Mật khẩu mới</label><input id="newPassword" name="newPassword" type="password" autocomplete="new-password" minlength="8" required aria-describedby="newPasswordHelp passwordMessage">'+
          '<p id="newPasswordHelp" class="password-hint">Ít nhất 8 ký tự và khác mật khẩu cũ.</p>'+
          '<label for="confirmPassword">Nhập lại mật khẩu mới</label><input id="confirmPassword" name="confirmPassword" type="password" autocomplete="new-password" minlength="8" required aria-describedby="passwordMessage">'+
          '<button class="button button-primary" type="submit">Đổi mật khẩu</button>'+
        '</fieldset><p id="passwordMessage" class="form-message" role="alert" aria-live="polite"></p>'+
      '</form></section>';
  }
  function passwordError(error){
    const code=error?.code||'';
    if(code==='current_required')return 'Vui lòng nhập mật khẩu cũ.';
    if(code==='new_required')return 'Vui lòng nhập mật khẩu mới.';
    if(code==='confirmation_required')return 'Vui lòng nhập lại mật khẩu mới để xác nhận.';
    if(code==='password_mismatch')return 'Hai lần nhập mật khẩu mới chưa trùng nhau.';
    if(code==='password_too_short')return 'Mật khẩu mới phải có ít nhất 8 ký tự.';
    if(code==='same_password')return 'Mật khẩu mới phải khác mật khẩu cũ.';
    if(['invalid_credentials','current_password_mismatch','current_password_required'].includes(code))return 'Mật khẩu cũ chưa đúng. Vui lòng kiểm tra và nhập lại.';
    if(code==='weak_password')return 'Mật khẩu mới chưa đáp ứng yêu cầu bảo mật của nhà trường. Hãy dùng mật khẩu dài hơn, có chữ hoa, chữ thường, số và ký tự đặc biệt.';
    if(['over_request_rate_limit','over_email_send_rate_limit','too_many_requests'].includes(code)||error?.status===429)return 'Bạn đã thử quá nhiều lần. Vui lòng chờ một lúc rồi thử lại.';
    if(['session_changed','session_not_found','refresh_token_not_found','reauthentication_needed','reauthentication_not_valid','email_not_confirmed'].includes(code))return 'Phiên xác thực đã thay đổi hoặc cần xác minh thêm. Hãy đăng nhập lại rồi thử đổi mật khẩu.';
    if(code==='password_update_unconfirmed')return 'Chưa xác nhận được kết quả đổi mật khẩu. Hãy đăng nhập lại để kiểm tra trước khi thử tiếp.';
    return 'Chưa đổi được mật khẩu. Kiểm tra kết nối rồi thử lại; nếu vẫn gặp lỗi, hãy liên hệ nhà trường.';
  }
  async function submitPasswordChange(form){
    if(passwordBusy)return;
    const message=form.querySelector('#passwordMessage');
    const fields=form.querySelector('fieldset');
    const button=form.querySelector('button[type="submit"]');
    const current=form.querySelector('#currentPassword');
    const next=form.querySelector('#newPassword');
    const confirmation=form.querySelector('#confirmPassword');
    message.textContent='';
    form.querySelectorAll('input').forEach(input=>input.removeAttribute('aria-invalid'));
    if(demoMode||!session?.user?.email||!client){message.textContent='Vui lòng đăng nhập bằng tài khoản thật để đổi mật khẩu.';return}
    if(!window.StudentPassword){message.textContent='Chưa tải được chức năng đổi mật khẩu. Hãy tải lại trang rồi thử lại.';return}
    const userId=session.user.id,email=session.user.email,attempt=authAttempt;
    const sameAccount=()=>!demoMode&&session?.user?.id===userId&&authAttempt===attempt;
    try{window.StudentPassword.validate(current.value,next.value,confirmation.value)}
    catch(error){
      message.textContent=passwordError(error);
      const input=form.querySelector('#'+error.field);
      if(input){input.setAttribute('aria-invalid','true');input.focus()}
      return;
    }
    passwordBusy=true;fields.disabled=true;form.setAttribute('aria-busy','true');
    button.textContent='Đang xác minh và đổi mật khẩu…';
    try{
      await window.StudentPassword.change({
        currentPassword:current.value,newPassword:next.value,confirmation:confirmation.value,email,userId,
        isCurrent:()=>sameAccount()&&form.isConnected,
        createVerifier:()=>window.supabase.createClient(window.SCHOOL_AUTH_CONFIG.supabaseUrl,window.SCHOOL_AUTH_CONFIG.publishableKey,{
          auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'student-password-verification'}
        })
      });
      form.reset();
      if(sameAccount()){
        // Password updates invalidate other sessions; return to a clean login.
        try{await client.auth.signOut({scope:'local'})}catch(error){}
        requestNo++;schools=[];ownerId='';showLogin('');
        $('#loginPassword').value='';
        $('#loginSuccess').textContent='Đổi mật khẩu thành công. Hãy đăng nhập lại bằng mật khẩu mới.';
        $('#loginSuccess').hidden=false;
        $('#loginPassword').focus();
      }
    }catch(error){
      if(form.isConnected&&sameAccount()){
        message.textContent=passwordError(error);
        if(['invalid_credentials','current_password_mismatch','current_password_required'].includes(error?.code))current.setAttribute('aria-invalid','true');
      }
    }finally{
      current.value='';next.value='';confirmation.value='';
      passwordBusy=false;fields.disabled=demoMode||!session?.user?.email;
      form.removeAttribute('aria-busy');button.textContent='Đổi mật khẩu';
      const visibleForm=$('#changePasswordForm');
      if(visibleForm)visibleForm.querySelector('fieldset').disabled=demoMode||!session?.user?.email;
    }
  }
  function renderView(){
    if(activeView==='profile')return profilePanel();
    const work=homeworkItems();
    if(activeView==='schedule')return heading('Thời khóa biểu của tôi','Lịch học của lớp '+(portal.class.name||'')+' · '+yearLabel(selectedYear))+schedulePanel(false);
    if(activeView==='homework'){
      const workList=homeworkItems('assignment'),tests=homeworkItems('online_test');
      return heading('Bài tập & kiểm tra','Nội dung và tài liệu giáo viên giao cho lớp '+(portal.class.name||''),work.length+' mục')+
        '<section class="surface"><div class="surface-head"><h3>Bài tập</h3><span class="pill">'+workList.length+'</span></div>'+homeworkPanel(workList,'Chưa có bài tập mới','Bài tập được giao sẽ hiện ở đây.')+'</section>'+
        '<section class="surface"><div class="surface-head"><h3>Bài kiểm tra online</h3><span class="pill">'+tests.length+'</span></div>'+homeworkPanel(tests,'Chưa có bài kiểm tra','Bài kiểm tra online được giáo viên giao sẽ hiện ở đây.')+'</section>';
    }
    if(activeView==='grades')return heading('Điểm của tôi','Điểm trong sổ đánh giá của lớp '+(portal.class.name||'')+'.',String((portal.grades||[]).length)+' lượt điểm')+gradesPanel();
    return '<h2 class="sr-only">Tổng quan</h2>'+
      '<div class="card-grid">'+statCard('Lớp học',portal.class.name||'—',portal.class.grade||'','users','gold')+statCard('Tiết học mỗi tuần',lessonCount(),'Theo thời khóa biểu hiện tại','clock')+statCard('Bài tập & kiểm tra',work.length,'Được giáo viên giao','book','blue')+'</div>'+
      schedulePanel(true)+
      '<section class="surface"><div class="surface-head"><h3>Bài tập và kiểm tra gần đây</h3><button class="button button-secondary" type="button" data-action="view-homework">Xem tất cả</button></div>'+homeworkPanel(work.slice(0,3),'Chưa có bài được giao','Khi giáo viên giao bài, nội dung sẽ xuất hiện ở đây.')+'</section>';
  }
  function makeDemo(year='2026-2027'){
    const demoStudentId='demo-student-01';
    const start=year.slice(0,4);
    const grade=10+Number(start)-2026;
    return {
      school:{name:'THPT Lê Quý Đôn'},
      student:{id:demoStudentId,fullName:'Nguyễn Minh An'},
      class:{id:'demo-10a1',name:grade+'A1',grade:'Khối '+grade,status:'Đang hoạt động',teacher:'Hoàng Ngọc Mai'},
      years:demoYears,current:year,
      schedule:[
        {day:1,period:1,subject:'Toán',teacher:'Võ Thành Long'},
        {day:1,period:2,subject:'Ngữ văn',teacher:'Nguyễn Thị Thu Hà'},
        {day:1,period:3,subject:'Tiếng Anh',teacher:'Bùi Thanh Vân'},
        {day:2,period:1,subject:'Vật lý',teacher:'Trần Minh Quang'},
        {day:2,period:2,subject:'Hóa học',teacher:'Lê Thị Thanh Tâm'},
        {day:3,period:1,subject:'Sinh học',teacher:'Hoàng Ngọc Mai'},
        {day:4,period:2,subject:'Tin học',teacher:'Đỗ Anh Tuấn'},
        {day:5,period:1,subject:'Lịch sử',teacher:'Phạm Quốc Bảo'}
      ],
      homework:[
        {id:'demo-homework-1',type:'assignment',subject:'Toán',title:'Ôn tập phương trình bậc nhất',instructions:'Hoàn thành bài 1 đến bài 5 trong vở bài tập.',dueDate:start+'-11-30',resourceUrl:'',attachments:[]},
        {id:'demo-test-1',type:'online_test',subject:'Tiếng Anh',title:'Kiểm tra từ vựng Unit 4',instructions:'Làm bài kiểm tra theo liên kết giáo viên gửi.',dueDate:start+'-12-02',resourceUrl:'https://example.com',attachments:[]}
      ],
      grades:[
        {id:'demo-grade-1',subject:'Toán',title:'Kiểm tra thường xuyên',score:8.5,updatedAt:start+'-11-18T08:00:00Z'},
        {id:'demo-grade-2',subject:'Ngữ văn',title:'Bài viết số 1',score:9,updatedAt:start+'-11-16T08:00:00Z'},
        {id:'demo-grade-3',subject:'Tiếng Anh',title:'Kiểm tra từ vựng',score:7.5,updatedAt:start+'-11-15T08:00:00Z'}
      ]
    };
  }
  async function downloadAttachment(button){
    if(demoMode){notify('Bản demo không có tệp thật để tải.',false);return}
    if(!client||!session||!button.dataset.path)return;
    const old=button.innerHTML;button.disabled=true;button.textContent='Đang mở tệp…';
    try{
      const result=await client.storage.from('teacher-homework-files').createSignedUrl(button.dataset.path,120);
      if(result.error)throw result.error;
      const url=result.data&&result.data.signedUrl;
      if(!url)throw new Error('signed_url_missing');
      window.location.assign(url);
    }catch(error){notify('Không mở được tệp. Hãy thử lại hoặc liên hệ giáo viên.',true)}
    finally{button.disabled=false;button.innerHTML=old}
  }
  function loadAuthSdk(){
    return new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/dist/umd/supabase.js';
      script.integrity='sha384-uteMfOloLDGt042uDz+xHGF3ym63/WQ6rFq7murQRG8Ih7QrXGEGNtWd8688sb4O';
      script.crossOrigin='anonymous';
      const finish=error=>{
        window.clearTimeout(timeout);
        script.onload=null;
        script.onerror=null;
        if(error){script.remove();reject(error)}
        else resolve();
      };
      const timeout=window.setTimeout(()=>finish(new Error('auth_sdk_timeout')),10000);
      script.onload=()=>finish();
      script.onerror=()=>finish(new Error('auth_sdk_unavailable'));
      document.head.append(script);
    });
  }
  async function createAuthClient(){
    const config=window.SCHOOL_AUTH_CONFIG||{};
    if(!config.supabaseUrl||!config.publishableKey)throw new Error('auth_config_missing');
    if(typeof window.supabase?.createClient!=='function')await loadAuthSdk();
    const authClient=window.supabase.createClient(config.supabaseUrl,config.publishableKey,{
      auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}
    });
    authClient.auth.onAuthStateChange(event=>{
      if(event==='SIGNED_OUT'&&!demoMode&&session){
        requestNo++;schools=[];ownerId='';showLogin('');
      }
    });
    client=authClient;
    return authClient;
  }
  function connectAuth(){
    if(!authReady){
      authReady=createAuthClient().catch(error=>{authReady=null;throw error});
    }
    return authReady;
  }
  async function restoreSession(){
    const attempt=authAttempt;
    try{
      const authClient=await connectAuth();
      if(attempt!==authAttempt)return;
      const result=await authClient.auth.getSession();
      if(attempt!==authAttempt)return;
      if(result.error)throw result.error;
      if(result.data?.session){session=result.data.session;loadSchools('')}
    }catch(error){
      if(attempt===authAttempt)loginError.textContent=client?'Không khôi phục được phiên. Đăng nhập lại để tiếp tục.':authUnavailable;
    }
  }
  function setLoginBusy(message){
    loginButton.disabled=Boolean(message);
    loginButton.textContent=message||'Đăng nhập';
  }
  menuButton?.addEventListener('click',()=>setMenu(true));
  menuClose?.addEventListener('click',()=>setMenu(false));
  menuBackdrop?.addEventListener('click',()=>setMenu(false));
  compactLayout.addEventListener('change',()=>setMenu(false));
  document.addEventListener('keydown',event=>{
    if(!sidebar?.classList.contains('open'))return;
    if(event.key==='Escape'){
      event.preventDefault();
      setMenu(false);
    }
    if(event.key==='Tab'){
      const edge=event.shiftKey?menuClose:$('#signOutButton');
      if(document.activeElement===edge){
        event.preventDefault();
        (event.shiftKey?$('#signOutButton'):menuClose).focus();
      }
    }
  });
  document.addEventListener('click',event=>{
    const nav=event.target.closest('.nav-tab');
    if(nav){
      const menuOpen=sidebar?.classList.contains('open');
      if(menuOpen)setMenu(false,false);
      selectView(nav.dataset.view||'home',menuOpen);
      return;
    }
    const button=event.target.closest('[data-action]');
    if(!button)return;
    if(button.dataset.action==='view-homework')selectView('homework',true);
    if(button.dataset.action==='download')downloadAttachment(button);
    if(button.dataset.action==='reset-preferences'){
      preferences={...defaultPreferences};
      $('#themePreference').value=preferences.theme;
      $('#textSizePreference').value=preferences.textSize;
      $('#motionPreference').checked=preferences.reduceMotion;
      savePreferences(true);
    }
  });
  $('#viewContent').addEventListener('change',event=>{
    const control=event.target.closest('[data-preference]');
    if(!control)return;
    const key=control.dataset.preference;
    if(key==='theme'&&['system','light','dark'].includes(control.value))preferences.theme=control.value;
    else if(key==='textSize'&&['standard','large','extra-large'].includes(control.value))preferences.textSize=control.value;
    else if(key==='reduceMotion')preferences.reduceMotion=control.checked;
    else return;
    savePreferences();
  });
  $('#viewContent').addEventListener('submit',event=>{
    if(event.target.id!=='changePasswordForm')return;
    event.preventDefault();
    submitPasswordChange(event.target);
  });
  $('#loginForm').addEventListener('submit',async event=>{
    event.preventDefault();
    if(loginButton.disabled)return;
    const attempt=++authAttempt;
    const email=$('#loginEmail').value.trim(),password=$('#loginPassword').value;
    loginError.textContent='';
    $('#loginSuccess').hidden=true;
    setLoginBusy(client?'Đang đăng nhập…':'Đang kết nối…');
    let authClient;
    try{
      authClient=await connectAuth();
      if(attempt!==authAttempt)return;
      setLoginBusy('Đang đăng nhập…');
      const result=await authClient.auth.signInWithPassword({email:email,password:password});
      if(attempt!==authAttempt)return;
      if(result.error||!result.data?.session)throw result.error||new Error('session_missing');
      session=result.data.session;
      await loadSchools('');
    }catch(error){
      if(attempt===authAttempt)loginError.textContent=authClient?'Email hoặc mật khẩu chưa đúng, hoặc tài khoản chưa được xác nhận.':authUnavailable;
    }finally{
      if(attempt===authAttempt)setLoginBusy('');
    }
  });
  $('#demoButton').addEventListener('click',()=>{
    authAttempt++;requestNo++;
    setLoginBusy('');
    demoMode=true;session=null;schools=[];ownerId='';portal=makeDemo();selectedYear=portal.current;activeView='home';
    $('#schoolPickerWrap').hidden=true;
    renderPortal();
  });
  $('#schoolSelect').addEventListener('change',()=>{
    const school=schools.find(item=>item.owner_id===$('#schoolSelect').value);
    if(!school)return;
    ownerId=school.owner_id;
    $('#schoolName').textContent=school.school&&school.school.name||'Cổng học sinh';
    selectedYear=school.years[0]||'';
    showYearOptions([]);
    loadPortal(ownerId,selectedYear);
  });
  $('#yearSelect').addEventListener('change',()=>{
    selectedYear=$('#yearSelect').value;
    if(demoMode){portal=makeDemo(selectedYear);renderPortal();return}
    loadPortal(ownerId,selectedYear);
  });
  $('#refreshButton').addEventListener('click',()=>{
    if(demoMode){portal=makeDemo(selectedYear);renderPortal();return}
    if(session)loadSchools(ownerId);
  });
  $('#signOutButton').addEventListener('click',async()=>{
    if(!demoMode&&client)await client.auth.signOut();
    schools=[];ownerId='';requestNo++;
    showLogin('');
    $('#loginEmail').focus();
  });
  setMenu(false,false);
  setLoginBusy('');
  restoreSession();
})();
