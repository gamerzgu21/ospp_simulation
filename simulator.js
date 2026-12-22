(function () {
  const $ = (id) => document.getElementById(id);
  const VADDR = '0x7ffd4a2c1044';
  const VPAGE = '0x7ffd4a2c1';

  let steps = [];
  let idx = 0;
  let timer = null;

  function permBadge(mode) {
    if (mode === 'rw') return '<span class="pill ok">R/W (Writable)</span>';
    if (mode === 'cow') return '<span class="pill warn">R/O + COW</span>';
    return '&mdash;';
  }

  function buildSteps(cfg) {
    const { scenario, initVal, childVal, parentVal, ppid, cpid } = cfg;
    const list = [];

    // Step 0: Parent startup before fork()
    list.push({
      banner: `Step 1: Parent (PID ${ppid}) initializes data = ${initVal} before fork().`,
      bannerType: '',
      code: `int data = ${initVal};\nprintf("Parent Process Started\\nParent PID: %d\\nInitial data: %d\\n", getpid(), data);`,
      pState: ['Running', 'info'],
      pCard: 'running',
      pFrame: 'Frame #42',
      pPerm: 'rw',
      pVal: String(initVal),
      cExists: false,
      cState: ['Not created', ''],
      cCard: '',
      f42: { status: 'active-private', ref: 'refcount = 1', val: `data = ${initVal}`, owner: `Mapped by: Parent (${ppid})` },
      f78: { status: 'inactive', ref: 'Free', val: 'Unallocated', owner: 'Mapped by: None' },
      faults: 0,
      term: [
        '$ ./cow_demo',
        'Parent Process Started',
        `Parent PID: ${ppid}`,
        `Initial data: ${initVal}`
      ],
      log: { text: `Parent (PID ${ppid}) allocates stack page in Frame #42 (R/W, data=${initVal}).`, cls: 'current' }
    });

    // Step 1: fork() called
    list.push({
      banner: `Step 2: fork() creates Child (PID ${cpid}). Both share Frame #42 marked Read-Only (COW).`,
      bannerType: 'shared',
      code: 'pid_t pid = fork(); // Kernel duplicates page tables, marks pages Read-Only + COW',
      pState: ['Waiting (wait)', 'warn'],
      pCard: 'waiting',
      pFrame: 'Frame #42',
      pPerm: 'cow',
      pVal: String(initVal),
      cExists: true,
      cState: ['Running', 'info'],
      cCard: 'running',
      cFrame: 'Frame #42 (shared)',
      cPerm: 'cow',
      cVal: String(initVal),
      f42: { status: 'active-shared', ref: 'refcount = 2', val: `data = ${initVal}`, owner: `Shared: Parent (${ppid}) & Child (${cpid})` },
      f78: { status: 'inactive', ref: 'Free', val: 'Unallocated', owner: 'Mapped by: None' },
      faults: 0,
      term: [],
      log: { text: `fork() created PID ${cpid}. Frame #42 shared (refcount=2); both PTEs marked R/O + COW. Parent calls wait(NULL).`, cls: 'current' }
    });

    // Step 2: Child reads data
    list.push({
      banner: `Step 3: Child reads data (${initVal}). Reads are allowed on R/O pages — no copy occurs.`,
      bannerType: 'shared',
      code: 'printf("\\nChild Process Started\\n");\nprintf("Child PID: %d\\n", getpid());\nprintf("Child reads data: %d\\n", data);',
      pState: ['Waiting (wait)', 'warn'],
      pCard: 'waiting',
      pFrame: 'Frame #42',
      pPerm: 'cow',
      pVal: String(initVal),
      cExists: true,
      cState: ['Reading data', 'info'],
      cCard: 'running',
      cFrame: 'Frame #42 (shared)',
      cPerm: 'cow',
      cVal: String(initVal),
      f42: { status: 'active-shared', ref: 'refcount = 2', val: `data = ${initVal}`, owner: `Shared: Parent (${ppid}) & Child (${cpid})` },
      f78: { status: 'inactive', ref: 'Free', val: 'Unallocated', owner: 'Mapped by: None' },
      faults: 0,
      term: [
        '',
        'Child Process Started',
        `Child PID: ${cpid}`,
        `Child reads data: ${initVal}`
      ],
      log: { text: `Child read ${VADDR} -> Frame #42 (${initVal}). Read access permitted; 0 bytes copied.`, cls: 'current' }
    });

    if (scenario === 'readonly') {
      list.push({
        banner: 'Step 4: Child exits without writing. Zero page faults occurred and Frame #42 was never copied.',
        bannerType: 'done',
        code: '// Child exits without modifying data\nwait(NULL); // Parent resumes',
        pState: ['Running', 'ok'],
        pCard: 'running',
        pFrame: 'Frame #42',
        pPerm: 'rw',
        pVal: String(initVal),
        cExists: true,
        cState: ['Exited', 'ok'],
        cCard: '',
        cFrame: 'Unmapped',
        cPerm: '',
        cVal: String(initVal),
        f42: { status: 'active-private', ref: 'refcount = 1', val: `data = ${initVal}`, owner: `Mapped by: Parent (${ppid})` },
        f78: { status: 'inactive', ref: 'Free', val: 'Unallocated', owner: 'Mapped by: None' },
        faults: 0,
        term: [
          '',
          'Parent Process After Child Execution',
          `Parent data remains: ${initVal}`,
          `Parent address of data: ${VADDR}`
        ],
        log: { text: `Child exited without writing. Frame #42 refcount dropped to 1; Parent kept R/W access with 0 copies.`, cls: 'copy' }
      });
      return list;
    }

    // Step 3: Child attempts write -> Page Fault
    list.push({
      banner: `Step 4: PAGE FAULT! Child attempts data = ${childVal} on a Read-Only (COW) page.`,
      bannerType: 'fault',
      code: `data = ${childVal}; // CPU traps: write attempted on R/O page ${VADDR}`,
      pState: ['Waiting (wait)', 'warn'],
      pCard: 'waiting',
      pFrame: 'Frame #42',
      pPerm: 'cow',
      pVal: String(initVal),
      cExists: true,
      cState: ['Page Fault!', 'bad'],
      cCard: 'faulting',
      cFrame: 'Frame #42 (trapped)',
      cPerm: 'cow',
      cVal: String(initVal),
      f42: { status: 'active-shared', ref: 'refcount = 2', val: `data = ${initVal}`, owner: `Write trap from Child (${cpid})` },
      f78: { status: 'inactive', ref: 'Allocating...', val: 'Pending copy', owner: 'Kernel fault handler' },
      faults: 1,
      term: [],
      log: { text: `PAGE FAULT on ${VADDR}: Child (${cpid}) attempted write on R/O COW page. Kernel invoked.`, cls: 'fault' }
    });

    // Step 4: Kernel allocates Frame #78, copies page, resumes write
    list.push({
      banner: `Step 5: Kernel allocates Frame #78, copies page, sets Child PTE to R/W, and writes ${childVal}.`,
      bannerType: 'done',
      code: `// Kernel copied Frame #42 -> Frame #78, updated Child PTE to R/W, retried:\ndata = ${childVal};`,
      pState: ['Waiting (wait)', 'warn'],
      pCard: 'waiting',
      pFrame: 'Frame #42',
      pPerm: 'rw',
      pVal: String(initVal),
      cExists: true,
      cState: ['Running (isolated)', 'ok'],
      cCard: 'running',
      cFrame: 'Frame #78 (private)',
      cPerm: 'rw',
      cVal: String(childVal),
      f42: { status: 'active-private', ref: 'refcount = 1', val: `data = ${initVal}`, owner: `Mapped by: Parent (${ppid})` },
      f78: { status: 'active-private', ref: 'refcount = 1', val: `data = ${childVal}`, owner: `Mapped by: Child (${cpid})` },
      faults: 1,
      term: [],
      log: { text: `Kernel allocated Frame #78, copied ${initVal}, updated Child PTE (${VADDR} -> #78, R/W), and wrote ${childVal}.`, cls: 'copy' }
    });

    // Step 5: Child prints modified value and address
    list.push({
      banner: `Step 6: Child prints data = ${childVal} and virtual address ${VADDR}, then exits.`,
      bannerType: '',
      code: 'printf("Child modifies data to: %d\\n", data);\nprintf("Child address of data: %p\\n", (void *)&data);',
      pState: ['Waiting (wait)', 'warn'],
      pCard: 'waiting',
      pFrame: 'Frame #42',
      pPerm: 'rw',
      pVal: String(initVal),
      cExists: true,
      cState: ['Finished', 'ok'],
      cCard: '',
      cFrame: 'Frame #78 (private)',
      cPerm: 'rw',
      cVal: String(childVal),
      f42: { status: 'active-private', ref: 'refcount = 1', val: `data = ${initVal}`, owner: `Mapped by: Parent (${ppid})` },
      f78: { status: 'active-private', ref: 'refcount = 1', val: `data = ${childVal}`, owner: `Mapped by: Child (${cpid})` },
      faults: 1,
      term: [
        `Child modifies data to: ${childVal}`,
        `Child address of data: ${VADDR}`
      ],
      log: { text: `Child printed data=${childVal} at virtual address ${VADDR} (Frame #78).`, cls: 'current' }
    });

    // Step 6: Parent resumes after wait(NULL)
    list.push({
      banner: `Step 7: Parent resumes after wait(NULL). Same virtual address ${VADDR}, still data = ${initVal}!`,
      bannerType: 'done',
      code: 'wait(NULL);\nprintf("\\nParent Process After Child Execution\\n");\nprintf("Parent data remains: %d\\n", data);\nprintf("Parent address of data: %p\\n", (void *)&data);',
      pState: ['Running', 'ok'],
      pCard: 'running',
      pFrame: 'Frame #42',
      pPerm: 'rw',
      pVal: String(initVal),
      cExists: true,
      cState: ['Exited', 'ok'],
      cCard: '',
      cFrame: 'Freed on exit',
      cPerm: '',
      cVal: String(childVal),
      f42: { status: 'active-private', ref: 'refcount = 1', val: `data = ${initVal}`, owner: `Mapped by: Parent (${ppid})` },
      f78: { status: 'inactive', ref: 'Freed (was 1)', val: `Last value: ${childVal}`, owner: 'Reclaimed on child exit' },
      faults: 1,
      term: [
        '',
        'Parent Process After Child Execution',
        `Parent data remains: ${initVal}`,
        `Parent address of data: ${VADDR}`
      ],
      log: { text: `Parent woke from wait(NULL). Virtual ${VADDR} still maps to Frame #42 (${initVal}).`, cls: 'copy' }
    });

    if (scenario === 'both_write') {
      list.push({
        banner: `Step 8: Parent writes data = ${parentVal}. No page fault needed because refcount = 1!`,
        bannerType: 'done',
        code: `data = ${parentVal}; // Frame #42 is private to Parent (R/W, refcount = 1)\nprintf("Parent updated data: %d\\n", data);`,
        pState: ['Finished', 'ok'],
        pCard: 'running',
        pFrame: 'Frame #42',
        pPerm: 'rw',
        pVal: String(parentVal),
        cExists: true,
        cState: ['Exited', 'ok'],
        cCard: '',
        cFrame: 'Freed on exit',
        cPerm: '',
        cVal: String(childVal),
        f42: { status: 'active-private', ref: 'refcount = 1', val: `data = ${parentVal}`, owner: `Mapped by: Parent (${ppid})` },
        f78: { status: 'inactive', ref: 'Freed', val: `Last value: ${childVal}`, owner: 'Reclaimed' },
        faults: 1,
        term: [`Parent updated data: ${parentVal}`],
        log: { text: `Parent wrote ${parentVal} directly into Frame #42 with no extra page fault (refcount was already 1).`, cls: 'copy' }
      });
    }

    return list;
  }

  function render() {
    const s = steps[idx];
    if (!s) return;

    const banner = $('stepBanner');
    banner.textContent = s.banner;
    banner.className = 'status-banner' + (s.bannerType ? ' ' + s.bannerType : '');

    $('codeLineBox').textContent = s.code;
    $('faultCounter').textContent = `Page Faults: ${s.faults}`;

    // Parent card
    $('pTitle').textContent = `Parent (PID ${$('ppid').value})`;
    $('pState').textContent = s.pState[0];
    $('pState').className = 'pill ' + s.pState[1];
    $('parentCard').className = 'proc-card' + (s.pCard ? ' ' + s.pCard : '');
    $('pVaddr').textContent = VADDR;
    $('pFrame').textContent = s.pFrame;
    $('pPerm').innerHTML = permBadge(s.pPerm);
    $('pVal').textContent = s.pVal;

    // Child card
    $('cTitle').textContent = `Child (PID ${$('cpid').value})`;
    $('cState').textContent = s.cState[0];
    $('cState').className = 'pill ' + s.cState[1];
    $('childCard').className = 'proc-card' + (s.cCard ? ' ' + s.cCard : '');
    $('cVaddr').textContent = s.cExists ? VADDR : '—';
    $('cVpage').textContent = s.cExists ? VPAGE : '—';
    $('cFrame').textContent = s.cExists ? s.cFrame : '—';
    $('cPerm').innerHTML = s.cExists ? permBadge(s.cPerm) : '—';
    $('cVal').textContent = s.cExists ? s.cVal : '—';

    // RAM frames
    const f42 = $('frame42');
    f42.className = 'ram-frame ' + s.f42.status;
    $('f42Ref').textContent = s.f42.ref;
    $('f42Val').textContent = s.f42.val;
    $('f42Owner').textContent = s.f42.owner;

    const f78 = $('frame78');
    f78.className = 'ram-frame ' + s.f78.status;
    $('f78Ref').textContent = s.f78.ref;
    $('f78Val').textContent = s.f78.val;
    $('f78Owner').textContent = s.f78.owner;

    // Cumulative terminal output up to idx
    const termLines = [];
    for (let i = 0; i <= idx; i++) {
      termLines.push(...steps[i].term);
    }
    $('simTerm').textContent = termLines.join('\n');

    // Cumulative kernel log up to idx
    const logEl = $('kernelLog');
    logEl.innerHTML = '';
    for (let i = 0; i <= idx; i++) {
      const li = document.createElement('li');
      li.textContent = steps[i].log.text;
      if (i === idx) li.className = steps[i].log.cls || 'current';
      logEl.appendChild(li);
    }
    logEl.scrollTop = logEl.scrollHeight;

    $('prevBtn').disabled = idx === 0;
    $('nextBtn').disabled = idx === steps.length - 1;
  }

  function stopAuto() {
    clearInterval(timer);
    timer = null;
    $('autoBtn').textContent = 'Auto play';
  }

  function readConfig() {
    const scenario = $('scenario').value;
    const initVal = Number($('initVal').value);
    const childVal = Number($('childVal').value);
    const parentVal = Number($('parentVal').value);
    const ppid = Number($('ppid').value);
    const cpid = Number($('cpid').value);

    const err = $('inputErr');
    if (!Number.isInteger(initVal) || !Number.isInteger(childVal) || !Number.isInteger(parentVal)) {
      err.hidden = false;
      err.textContent = 'Please enter whole integers for data values.';
      return null;
    }
    if (!Number.isInteger(ppid) || !Number.isInteger(cpid) || ppid < 1 || cpid < 1 || ppid === cpid) {
      err.hidden = false;
      err.textContent = 'Parent PID and Child PID must be distinct positive integers.';
      return null;
    }
    err.hidden = true;
    return { scenario, initVal, childVal, parentVal, ppid, cpid };
  }

  function initSim() {
    stopAuto();
    const cfg = readConfig();
    if (!cfg) return;
    steps = buildSteps(cfg);
    idx = 0;
    render();
  }

  function syncScenarioInputs() {
    const sc = $('scenario').value;
    $('childValWrap').hidden = sc === 'readonly';
    $('parentValWrap').hidden = sc !== 'both_write';
  }

  $('scenario').addEventListener('change', () => {
    syncScenarioInputs();
    initSim();
  });
  $('applyBtn').addEventListener('click', initSim);
  $('resetBtn').addEventListener('click', () => {
    stopAuto();
    idx = 0;
    render();
  });
  $('prevBtn').addEventListener('click', () => {
    stopAuto();
    if (idx > 0) { idx--; render(); }
  });
  $('nextBtn').addEventListener('click', () => {
    stopAuto();
    if (idx < steps.length - 1) { idx++; render(); }
  });
  $('autoBtn').addEventListener('click', () => {
    if (timer) {
      stopAuto();
      return;
    }
    if (idx >= steps.length - 1) idx = 0;
    render();
    $('autoBtn').textContent = 'Pause';
    timer = setInterval(() => {
      if (idx >= steps.length - 1) {
        stopAuto();
      } else {
        idx++;
        render();
      }
    }, Number($('speed').value));
  });

  syncScenarioInputs();
  initSim();
})();
