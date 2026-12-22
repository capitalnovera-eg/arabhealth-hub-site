// Arab Health sites — menu, directory read from the clinic system, appointment request form
(function () {
  'use strict';

  /* ---------------- build check ----------------
     A page can arrive from the browser cache a deploy behind, which makes a fresh
     change look missing. Ask for the current build id and reload once when this
     copy is older, so nobody has to know to hard-reload. */
  (function () {
    var el = document.documentElement;
    var mine = el.getAttribute('data-build');
    var url = el.getAttribute('data-build-url');
    if (!mine || !url || !window.fetch) return;
    fetch(url + '?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (b) {
        if (!b || !b.build || b.build === mine) return;
        try {
          if (sessionStorage.getItem('ah-build') === b.build) return;
          sessionStorage.setItem('ah-build', b.build);
        } catch (e) {}
        location.reload();
      })
      .catch(function () {});
  })();
  var isAr = document.documentElement.lang === 'ar';
  var PHONE = '01040026961';

  /* ---------------- menu ---------------- */
  var toggle = document.querySelector('.menu-toggle');
  var nav = document.getElementById('site-nav');
  if (toggle && nav) {
    toggle.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  /* ---------------- directory (branches, doctors, schedules) ----------------
     Read-only from the clinic system's public endpoint. Cached in the browser
     for ten minutes so page loads do not hit their server every time; if the
     system cannot be reached the last copy is used when it is under a day old,
     and otherwise a clear message is shown instead of an empty list. */
  var ENDPOINT = document.body.getAttribute('data-ah-directory') || '';
  // The clinic's own published facts, used only where the system returns nothing yet.
  var PUBS = window.AH_PUBLISHED || null;

  // Show the published address and hours straight away, so the page never sits empty
  // while the system answers; the system's own values replace them when they arrive.
  function prefillPublished() {
    if (!PUBS) return;
    var fields = document.querySelectorAll('[data-ah-field]');
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i], which = f.getAttribute('data-ah-field');
      var v = '';
      if (which === 'address') v = pick(val(PUBS.address_ar), val(PUBS.address_en));
      if (which === 'hours') v = pick(val(PUBS.hours_ar), val(PUBS.hours_en));
      if (v && !val(f.textContent).replace('…', '')) f.textContent = v;
    }
  }
  prefillPublished();
  // How long a cached copy counts as current. Short on purpose: a change made in the system
  // has to show on the site on an ordinary refresh, not after ten minutes.
  var TTL = 60 * 1000;
  var STALE = 24 * 60 * 60 * 1000;
  // v2: the old key is ignored on purpose, so a browser holding a copy from before a change
  // fetches the live directory on its next refresh.
  var CACHE_KEY = 'ah-directory-v2';
  var OLD_CACHE_KEYS = ['ah-directory-v1'];
  // True when the system could not be reached and a cached copy is standing in.
  var OFFLINE = false;
  // True when the copy just painted came from the cache rather than the system.
  var FROM_CACHE = false;
  var DAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  var DAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

  function arDigits(s) {
    return String(s).replace(/[0-9]/g, function (d) { return AR_DIGITS.charAt(+d); });
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function val(v) { return v === undefined || v === null ? '' : String(v).trim(); }
  // A field that should be English but holds Arabic text is not an English value: the system's
  // branch form can carry the Arabic address in both language fields.
  function hasArabic(v) { return /[\u0600-\u06FF]/.test(val(v)); }
  function pick(ar, en) { return (!isAr && val(en)) ? en : ar; }
  function str(o, a, b) { return pick(val(o[a]), b ? val(o[b]) : ''); }

  function readCache(maxAge) {
    try {
      var raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      var o = JSON.parse(raw);
      if (!o || !o.at || !o.data || (Date.now() - o.at) > maxAge) return null;
      return o.data;
    } catch (e) { return null; }
  }
  function writeCache(data) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), data: data })); } catch (e) {}
  }
  (function dropOldCaches() {
    try { OLD_CACHE_KEYS.forEach(function (k) { localStorage.removeItem(k); }); } catch (e) {}
  })();
  function fetchLive() {
    return fetch(ENDPOINT, { headers: { Accept: 'application/json' }, mode: 'cors', cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('http ' + r.status);
        return r.json();
      })
      .then(function (d) {
        if (!d || typeof d !== 'object') throw new Error('bad body');
        return d;
      });
  }
  function load() {
    var fresh = readCache(TTL);
    if (fresh) { FROM_CACHE = true; return Promise.resolve(fresh); }
    FROM_CACHE = false;
    return fetchLive()
      .then(function (d) {
        writeCache(d);
        OFFLINE = false;
        return d;
      })
      .catch(function (err) {
        var stale = readCache(STALE);
        if (stale) { OFFLINE = true; return stale; }
        throw err;
      });
  }
  // What the page draws, as a value that changes when the system publishes something new.
  function snapshotId(d) {
    var ids = (Array.isArray(d.doctors) ? d.doctors : []).map(function (x) { return val(x.id); }).join(',');
    return [val(d.updated_at), ids, (Array.isArray(d.specialties) ? d.specialties.length : 0),
      (Array.isArray(d.branches) ? d.branches.length : 0)].join('|');
  }

  function dayIndex(d, conv) {
    if (d === undefined || d === null) return null;
    var s = String(d).trim();
    if (s && !/^\d+$/.test(s)) {
      var names = {
        sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
        'الأحد': 0, 'الاحد': 0, 'الإثنين': 1, 'الاثنين': 1, 'الثلاثاء': 2,
        'الأربعاء': 3, 'الاربعاء': 3, 'الخميس': 4, 'الجمعة': 5, 'السبت': 6
      };
      var k = s.toLowerCase();
      return (k in names) ? names[k] : null;
    }
    var n = parseInt(s, 10);
    if (isNaN(n)) return null;
    if (conv === 'sunday0') return ((n % 7) + 7) % 7;
    return n % 7; // iso: 1 Monday … 6 Saturday, 7 Sunday
  }
  function dayName(i) { return i === null ? '' : (isAr ? DAYS_AR[i] : DAYS_EN[i]); }

  function time(t) {
    var m = /^(\d{1,2}):(\d{2})/.exec(val(t));
    if (!m) return val(t);
    var h = +m[1], mi = m[2];
    var h12 = h % 12; if (h12 === 0) h12 = 12;
    var s = h12 + (mi === '00' ? '' : ':' + mi);   // 10 AM, not 10:00 AM; 10:30 keeps its minutes
    if (isAr) s = arDigits(s);
    return s + ' ' + (h < 12 ? (isAr ? 'ص' : 'AM') : (isAr ? 'م' : 'PM'));
  }
  function span(from, to) {
    if (!val(from) && !val(to)) return '';
    if (!val(to)) return time(from);
    return time(from) + ' – ' + time(to);
  }

  // rows of {day, from, to, closed} -> short lines, in the visitor's language:
  //   all seven days alike  -> "Daily · 10 AM – 11 PM" / "يومياً · ١٠ ص – ١١ م"
  //   consecutive days alike -> one range, never a list of seven
  //   a closed day           -> "Closed Friday" / "الجمعة مغلق"
  function groups(rows, conv) {
    var map = {}, order = [], dayLabel = {};
    (rows || []).forEach(function (r) {
      if (!r) return;
      var i = dayIndex(r.day !== undefined ? r.day : r.weekday, conv);
      var nm = isAr ? (val(r.day_ar) || val(r.day_en)) : (val(r.day_en) || val(r.day_ar));
      if (i !== null && nm) dayLabel[i] = nm;
      var closed = (r.closed === true) || (!val(r.from) && !val(r.to));
      var txt = closed ? '' : span(r.from, r.to);
      if (i === null && !txt) return;
      var key = closed ? 'closed' : txt;
      if (!map[key]) { map[key] = { days: [], text: txt, closed: closed }; order.push(key); }
      if (i !== null && map[key].days.indexOf(i) === -1) map[key].days.push(i);
    });
    var out = order.map(function (k) {
      var g = map[k];
      g.days.sort(function (a, b) {
        var oa = isAr ? a : ((a + 6) % 7), ob = isAr ? b : ((b + 6) % 7);
        return oa - ob;
      });
      var label = '', names = '';
      if (g.days.length === 7) {
        // open every day: the weekday lines, then the hours on their own line
        label = g.closed ? (isAr ? 'مغلق يومياً' : 'Closed every day')
          : (isAr ? 'السبت · الأحد · الاثنين\nالثلاثاء · الأربعاء · الخميس\nالجمعة'
                  : 'Saturday · Sunday · Monday\nTuesday · Wednesday · Thursday\nFriday');
      } else if (g.days.length) {
        var runs = [], start = g.days[0], prev = g.days[0];
        for (var j = 1; j < g.days.length; j++) {
          if (g.days[j] === prev + 1) { prev = g.days[j]; continue; }
          runs.push([start, prev]); start = prev = g.days[j];
        }
        runs.push([start, prev]);
        var dn = function (i) { return dayLabel[i] || dayName(i); };
        names = runs.map(function (r) {
          return r[0] === r[1] ? dn(r[0]) : dn(r[0]) + ' – ' + dn(r[1]);
        }).join(isAr ? '، ' : ', ');
        label = g.closed ? (isAr ? names + ' مغلق' : 'Closed ' + names) : names;
      }
      var firstIdx = g.days.length ? (isAr ? g.days[0] : ((g.days[0] + 6) % 7)) : 99;
      return { label: label, text: g.closed ? '' : g.text, first: firstIdx };
    }).sort(function (a, b) { return a.first - b.first; });
    return out;
  }

  function branchesOf(d) {
    return (Array.isArray(d.branches) ? d.branches : []).filter(function (b) {
      return b && (val(b.name_ar) || val(b.name) || val(b.name_en));
    });
  }
  function branchName(b) { return pick(val(b.name_ar) || val(b.name), val(b.name_en)); }
  function branchAddress(b) { return pick(val(b.address_ar) || val(b.address), val(b.address_en)); }
  function hoursOf(b, conv) {
    if (Array.isArray(b.hours) && b.hours.length) return groups(b.hours, conv);
    var t = b.hours_text;
    var s = (t && typeof t === 'object') ? pick(val(t.ar), val(t.en)) : (val(t) || val(b.hours));
    return s ? [{ label: '', text: s, first: 0 }] : [];
  }
  // branches, with the published facts filling only the fields the system leaves empty
  function branchesWithFallback(data) {
    var list = branchesOf(data);
    if (!PUBS || list.length !== 1) return list;
    var b = list[0];
    var out = {
      id: b.id, name_ar: b.name_ar, name_en: b.name_en, phone: b.phone, map_url: b.map_url,
      hours: b.hours, hours_text: b.hours_text, address_ar: b.address_ar, address_en: b.address_en, address: b.address
    };
    // The system holds the Arabic address only today, so an English page falls back to the
    // clinic's own published English address rather than printing Arabic to an English reader.
    if (!val(out.address_ar) && !val(out.address)) out.address_ar = PUBS.address_ar;
    if (!val(out.address_en) || hasArabic(out.address_en)) out.address_en = PUBS.address_en;
    if (!val(out.phone)) out.phone = PUBS.phone;
    var hasHours = (Array.isArray(out.hours) && out.hours.length) ||
      (out.hours_text && typeof out.hours_text === 'object' && (val(out.hours_text.ar) || val(out.hours_text.en))) ||
      val(out.hours);
    if (!hasHours) out.hours_text = { ar: PUBS.hours_ar, en: PUBS.hours_en };
    if (!val(out.map_url)) out.map_url = PUBS.map_url;
    return [out];
  }

  // doctors, with the published doctor standing in only while the system has none
  function doctorsWithFallback(data) {
    var list = doctorsOf(data);
    if (list.length || !PUBS || !PUBS.doctors || !PUBS.doctors.length) return list;
    return PUBS.doctors.map(function (d, i) {
      return {
        id: 'published-' + i,
        name_ar: d.name_ar, name_en: d.name_en,
        title_ar: d.title_ar, title_en: d.title_en,
        specialty_ar: d.specialty_ar, specialty_en: d.specialty_en,
        bio_ar: (d.bio_ar || []).join('\n\n'), bio_en: (d.bio_en || []).join('\n\n')
      };
    });
  }

  function doctorsOf(d) {
    return (Array.isArray(d.doctors) ? d.doctors : []).filter(function (x) {
      return x && (val(x.name) || val(x.name_ar) || val(x.name_en));
    });
  }
  function doctorName(x) { return pick(val(x.name_ar) || val(x.name), val(x.name_en)); }
  function doctorTitle(x) { return pick(val(x.title_ar) || val(x.title), val(x.title_en)); }
  function doctorSpec(x) { return pick(val(x.specialty_ar) || val(x.specialty), val(x.specialty_en)); }
  function doctorDegree(x) { return pick(val(x.degree_ar), val(x.degree_en)); }
  function doctorSchedule(x, conv) {
    if (Array.isArray(x.hours) && x.hours.length) return groups(x.hours, conv);
    if (Array.isArray(x.schedule)) return groups(x.schedule, conv);
    if (Array.isArray(x.weekdays)) return groups(x.weekdays.map(function (w) { return { day: w }; }), conv);
    return [];
  }

  function chips(list, cls) {
    var wrap = el('div', cls || 'chips');
    list.forEach(function (g) {
      var c = el('span', 'chip');
      if (g.label) c.appendChild(el('b', null, g.label));
      if (g.text) { if (g.label && g.label.indexOf('\n') >= 0) c.appendChild(document.createElement('br'));
          c.appendChild(el('span', null, (g.label && g.label.indexOf('\n') < 0 ? ' · ' : '') + g.text)); }
      wrap.appendChild(c);
    });
    return wrap;
  }

  function stateBox(kind, message) {
    var box = el('div', 'state ' + kind);
    box.appendChild(el('p', null, message));
    var row = el('div', 'state-actions');
    var call = el('a', 'btn btn-ghost', isAr ? 'اتصل بنا' : 'Call us');
    call.href = 'tel:' + PHONE;
    var book = el('a', 'btn btn-primary', isAr ? 'أرسل طلب موعد' : 'Send a request');
    book.href = 'book.html';
    row.appendChild(call); row.appendChild(book);
    box.appendChild(row);
    return box;
  }

  function renderDoctors(host, data, conv, compact) {
    host.textContent = '';
    var list = doctorsWithFallback(data);
    if (!list.length) {
      host.appendChild(stateBox('empty', isAr
        ? 'لا يوجد أطباء منشورون في النظام حاليًا. اتصل بنا لمعرفة المتاح.'
        : 'No doctors are published in the system at the moment. Call us to check who is available.'));
      return;
    }
    var branches = branchesWithFallback(data);
    var grid = el('div', compact ? 'doc-grid compact' : 'doc-grid');
    list.forEach(function (x) {
      var card = el('article', 'doc-card');
      var head = el('div', 'doc-head');
      var photo = val(x.photo) || val(x.photo_url) || val(x.image);
      if (photo) {
        var img = el('img', 'doc-photo');
        img.src = photo;
        img.alt = doctorName(x);
        img.loading = 'lazy';
        head.appendChild(img);
      } else {
        head.appendChild(el('div', 'avatar', doctorName(x).replace(/^(ا\.|أ\.|د\.|Dr\.?)\s*/i, '').charAt(0) || 'د'));
      }
      var info = el('div', 'doc-info');
      var h3 = el('h3', null, doctorName(x));
      var deg = doctorDegree(x);
      if (deg) h3.appendChild(el('span', 'doc-degree', deg));
      info.appendChild(h3);
      var t = doctorTitle(x);
      if (t) info.appendChild(el('div', 'role', t));
      var spec = doctorSpec(x);
      if (spec) info.appendChild(el('span', 'badge', spec));
      head.appendChild(info);
      card.appendChild(head);

      if (!compact) {
        var bio = pick(val(x.bio_ar), val(x.bio_en));
        if (bio) {
          var bioBox = el('div', 'doc-bio');
          bio.split(/\n{2,}|\r\n{2,}/).forEach(function (para) {
            if (val(para)) bioBox.appendChild(el('p', null, val(para)));
          });
          card.appendChild(bioBox);
        }
      }

      var bId = x.branch_id !== undefined ? x.branch_id : x.branchId;
      var bName = '';
      if (bId !== undefined && bId !== null) {
        branches.forEach(function (b) { if (String(b.id) === String(bId)) bName = branchName(b); });
      }
      if (!bName) bName = pick(val(x.branch_ar) || val(x.branch), val(x.branch_en));

      var sched = doctorSchedule(x, conv);
      if (sched.length) {
        card.appendChild(el('div', 'doc-k', isAr ? 'أيام العيادة' : 'Clinic days'));
        card.appendChild(chips(sched, 'chips sched'));
      }
      if (bName) {
        var line = el('div', 'doc-branch');
        line.appendChild(el('span', 'doc-k', isAr ? 'الفرع: ' : 'Branch: '));
        line.appendChild(el('span', null, bName));
        card.appendChild(line);
      }
      var cta = el('div', 'doc-cta');
      // Booking is on the clinics site, not here.
      var bookLink = el('a', 'btn btn-primary', isAr ? 'احجز عبر موقع العيادات' : 'Book on the clinics site');
      bookLink.href = isAr ? 'https://clinics.arabhealthmedical.com/' : 'https://clinics.arabhealthmedical.com/en.html';
      cta.appendChild(bookLink);
      card.appendChild(cta);
      grid.appendChild(card);
    });
    host.appendChild(grid);
  }

  function renderBranches(host, data, conv) {
    host.textContent = '';
    var list = branchesWithFallback(data);
    if (!list.length) {
      host.appendChild(stateBox('empty', isAr
        ? 'لا توجد فروع منشورة في النظام حاليًا. اتصل بنا لمعرفة العنوان والمواعيد.'
        : 'No branches are published in the system at the moment. Call us for the address and hours.'));
      return;
    }
    var grid = el('div', 'branch-grid');
    list.forEach(function (b) {
      var card = el('article', 'branch-card');
      card.appendChild(el('h3', null, branchName(b)));
      var addr = branchAddress(b);
      if (addr) {
        card.appendChild(el('div', 'branch-k', isAr ? 'العنوان' : 'Address'));
        card.appendChild(el('p', null, addr));
        var map = el('a', 'link-more', isAr ? 'افتح في خرائط جوجل' : 'Open in Google Maps');
        map.href = val(b.map_url) || ('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(addr));
        map.rel = 'noopener';
        card.appendChild(map);
      }
      var hrs = hoursOf(b, conv);
      if (hrs.length) {
        card.appendChild(el('div', 'branch-k', isAr ? 'مواعيد العمل' : 'Opening hours'));
        card.appendChild(chips(hrs, 'chips sched'));
      }
      var phone = val(b.phone) || val(b.phone_number);
      if (phone) {
        card.appendChild(el('div', 'branch-k', isAr ? 'الهاتف' : 'Phone'));
        var tel = el('a', null, phone);   // numbers stay in Western digits in both languages
        tel.href = 'tel:' + phone;
        tel.dir = 'ltr';
        card.appendChild(tel);
      }
      grid.appendChild(card);
    });
    host.appendChild(grid);
  }

  function fillFacts(data, conv) {
    var b = branchesWithFallback(data)[0];
    var fields = document.querySelectorAll('[data-ah-field]');
    if (!fields.length) return;
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i];
      var which = f.getAttribute('data-ah-field');
      if (!b) { f.textContent = isAr ? 'اتصل بنا' : 'Call us'; continue; }
      if (which === 'address') f.textContent = branchAddress(b) || (isAr ? 'اتصل بنا' : 'Call us');
      if (which === 'hours') {
        var hrs = hoursOf(b, conv);
        f.textContent = hrs.length ? hrs.map(function (g) {
          if (!g.label) return g.text;
          return g.label + (g.label.indexOf('\n') >= 0 ? '\n' : ' · ') + g.text;
        }).join(' · ') : (isAr ? 'اتصل بنا' : 'Call us');
      }
      if (which === 'branch') f.textContent = branchName(b);
    }
  }

  function fillBookForm(data, conv) {
    var form = document.getElementById('booking-form');
    if (!form) return;
    var params = new URLSearchParams(location.search);

    var specs = (Array.isArray(data.specialties) ? data.specialties : []).filter(function (s) { return val(s); });
    var sel = form.querySelector('select[name=specialty]');
    if (sel && specs.length) {
      sel.textContent = '';
      var any = el('option', null, isAr ? 'غير محدد' : 'Not specified');
      any.value = '';
      sel.appendChild(any);
      specs.forEach(function (s) {
        var name = (s && typeof s === 'object')
          ? pick(val(s.ar) || val(s.name_ar) || val(s.name), val(s.en) || val(s.name_en))
          : val(s);
        if (!name) return;
        var o = el('option', null, name);
        o.value = name;
        sel.appendChild(o);
      });
    }
    var wantSpec = params.get('specialty');
    if (sel && wantSpec) {
      for (var i = 0; i < sel.options.length; i++) {
        if (sel.options[i].value === wantSpec) { sel.selectedIndex = i; break; }
      }
    }

    var bSel = form.querySelector('select[name=branch]');
    var branches = branchesWithFallback(data);
    if (bSel && branches.length) {
      bSel.textContent = '';
      branches.forEach(function (b, i) {
        var o = el('option', null, branchName(b));
        o.value = branchName(b);
        if (i === 0) o.selected = true;
        bSel.appendChild(o);
      });
    }
    var doc = params.get('doctor');
    if (doc && form.message && !val(form.message.value)) {
      form.message.value = (isAr ? 'الطبيب: ' : 'Doctor: ') + doc;
    }
  }

  function convention(data) {
    var c = val(data.weekday_convention) || val(data.day_convention) || '';
    if (/0\s*=\s*sun/i.test(c)) return 'sunday0';
    if (/1\s*=\s*mon/i.test(c)) return 'iso';
    return 'iso';
  }

  var regions = document.querySelectorAll('[data-ah-region]');
  if (ENDPOINT && (regions.length || document.getElementById('booking-form'))) {
    var conv = 'iso';
    for (var r = 0; r < regions.length; r++) {
      regions[r].appendChild(el('p', 'state loading', isAr ? 'جارٍ التحميل…' : 'Loading…'));
    }
    var paint = function (data) {
      conv = convention(data);
      for (var i = 0; i < regions.length; i++) {
        var host = regions[i];
        var kind = host.getAttribute('data-ah-region');
        var compact = host.getAttribute('data-ah-compact') === '1';
        if (kind === 'doctors') renderDoctors(host, data, conv, compact);
        if (kind === 'branches') renderBranches(host, data, conv);
      }
      fillFacts(data, conv);
      fillBookForm(data, conv);
    };
    load().then(function (data) {
      paint(data);
      // A cached copy is painted at once, and the system is asked again in the background:
      // when it has published something new the page repaints itself without a reload.
      if (!FROM_CACHE) return;
      fetchLive().then(function (live) {
        writeCache(live);
        OFFLINE = false;
        if (snapshotId(live) !== snapshotId(data)) paint(live);
      }).catch(function () {});
    }).catch(function () {
      var msg = isAr
        ? 'تعذّر عرض القائمة الآن. اتصل بنا على 01040026961 أو أرسل طلب موعد وسيتواصل معك فريق الاستقبال.'
        : 'We could not show this list right now. Call us on 01040026961, or send an appointment request and our reception team will contact you.';
      for (var i = 0; i < regions.length; i++) {
        regions[i].textContent = '';
        regions[i].appendChild(stateBox('err', msg));
      }
      var fields = document.querySelectorAll('[data-ah-field]');
      for (var j = 0; j < fields.length; j++) fields[j].textContent = isAr ? 'اتصل بنا' : 'Call us';
    });
  }

  /* ---------------- appointment request form ---------------- */
  var form = document.getElementById('booking-form');
  if (!form) return;

  var endpoint = form.getAttribute('data-endpoint');
  var ok = document.getElementById('result-ok');
  var err = document.getElementById('result-err');
  var btn = form.querySelector('button[type=submit]');

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (ok) ok.className = 'result';
    if (err) err.className = 'result';

    var data = {
      name: form.name.value.trim(),
      phone: form.phone.value.trim()
    };
    var specialty = form.specialty.value;
    var branch = form.branch ? form.branch.value : '';
    var day = form.day.value;
    var slot = form.slot.value;
    var message = form.message.value.trim();

    var parts = [];
    if (specialty) parts.push((isAr ? 'التخصص: ' : 'Specialty: ') + specialty);
    if (branch) parts.push((isAr ? 'الفرع: ' : 'Branch: ') + branch);
    if (day) parts.push((isAr ? 'اليوم المفضل: ' : 'Preferred day: ') + day);
    if (slot) parts.push((isAr ? 'الوقت المفضل: ' : 'Preferred time: ') + slot);
    if (message) parts.push((isAr ? 'ملاحظات: ' : 'Notes: ') + message);

    data.specialty = specialty;
    data.preferred_date = day;
    data.notes = parts.join(' | ');

    btn.disabled = true;
    var label = btn.textContent;
    btn.textContent = isAr ? 'جارٍ الإرسال…' : 'Sending…';

    fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(data)
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        return { status: res.status, body: body };
      });
    }).then(function (r) {
      if (r.status >= 200 && r.status < 300) {
        if (ok) {
          var ref = r.body && r.body.id ? ' ' + (isAr ? 'رقم الطلب: ' : 'Request number: ') + r.body.id : '';
          ok.textContent = (isAr
            ? 'تم إرسال طلبك. سيتواصل معك فريق الاستقبال لتأكيد الموعد.'
            : 'Your request has been sent. Our reception team will contact you to confirm the appointment.') + ref;
          ok.className = 'result ok';
        }
        form.reset();
      } else {
        throw new Error('bad status ' + r.status);
      }
    }).catch(function () {
      if (err) {
        err.textContent = isAr
          ? 'تعذّر إرسال الطلب. راجع الاسم ورقم الموبايل وحاول مرة أخرى، أو اتصل بنا على 01040026961.'
          : 'The request could not be sent. Check the name and mobile number and try again, or call us on 01040026961.';
        err.className = 'result err';
      }
    }).then(function () {
      btn.disabled = false;
      btn.textContent = label;
    });
  });

  /* ---------------- booking popup ----------------
     Opens over the doctors list, keeps the page where it was, and sends the same
     appointment request the booking page sends. */
  var modal = null, modalScrollY = 0;

  function onEscKey(e) { if (e.key === 'Escape') closeBooking(); }

  function closeBooking() {
    if (!modal) return;
    modal.parentNode.removeChild(modal);
    modal = null;
    document.body.style.overflow = '';
    document.removeEventListener('keydown', onEscKey);
    window.scrollTo(0, modalScrollY);
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function slotsBetween(from, to) {
    var a = /^(\d{1,2}):(\d{2})/.exec(val(from)), b = /^(\d{1,2}):(\d{2})/.exec(val(to));
    if (!a || !b) return [];
    var out = [], t = (+a[1]) * 60 + (+a[2]), end = (+b[1]) * 60 + (+b[2]);
    while (t + 30 <= end) { out.push(pad2(Math.floor(t / 60)) + ':' + pad2(t % 60)); t += 30; }
    return out;
  }

  function nextDateFor(dayIndex, conv) {
    var today = new Date();
    var iso = today.getDay() === 0 ? 7 : today.getDay();          // 1 Monday .. 7 Sunday
    var target = conv === 'sunday0' ? (dayIndex === 0 ? 7 : dayIndex) : (dayIndex === 0 ? 7 : dayIndex);
    var delta = (target - iso + 7) % 7;
    var d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + delta);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function openBooking(doc, data, conv) {
    if (modal) return;
    modalScrollY = window.scrollY || window.pageYOffset || 0;

    var overlay = el('div', 'modal');
    var card = el('div', 'modal-card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');

    var head = el('div', 'modal-head');
    var photo = val(doc.photo) || val(doc.photo_url) || val(doc.image);
    if (photo) {
      var img = el('img', 'modal-photo');
      img.src = photo; img.alt = doctorName(doc);
      head.appendChild(img);
    } else {
      head.appendChild(el('div', 'avatar', doctorName(doc).replace(/^(ا\.|أ\.|د\.|Dr\.?)\s*/i, '').charAt(0) || 'د'));
    }
    var info = el('div', 'modal-info');
    var h = el('h2', null, doctorName(doc));
    var deg = doctorDegree(doc);
    if (deg) h.appendChild(el('span', 'doc-degree', deg));
    info.appendChild(h);
    var spec = doctorSpec(doc);
    if (spec) info.appendChild(el('span', 'badge', spec));
    head.appendChild(info);
    var closeBtn = el('button', 'modal-close', '×');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', isAr ? 'إغلاق' : 'Close');
    closeBtn.addEventListener('click', closeBooking);
    head.appendChild(closeBtn);
    card.appendChild(head);

    var body = el('div', 'modal-body');
    var branches = branchesWithFallback(data);
    var bId = doc.branch_id !== undefined ? doc.branch_id : doc.branchId;
    var mine = branches.filter(function (b) { return bId === undefined || bId === null || String(b.id) === String(bId); });
    if (!mine.length) mine = branches;

    // branches
    body.appendChild(el('div', 'modal-k', isAr ? 'الفروع' : 'Branches'));
    var branchBox = el('div', 'modal-branches');
    mine.forEach(function (b) {
      branchBox.appendChild(el('span', 'chip', branchName(b)));
    });
    body.appendChild(branchBox);

    // days and hours
    var hours = Array.isArray(doc.hours) ? doc.hours.filter(function (r) { return r && !r.closed && val(r.from); }) : [];
    var allHours = Array.isArray(doc.hours) ? doc.hours : [];
    body.appendChild(el('div', 'modal-k', isAr ? 'أيام العيادة' : 'Clinic days'));
    if (allHours.length) {
      var chipsBox = el('div', 'chips sched');
      groups(allHours, conv).forEach(function (g) {
        var c = el('span', 'chip');
        if (g.label) c.appendChild(el('b', null, g.label));
        if (g.text) { if (g.label && g.label.indexOf('\n') >= 0) c.appendChild(document.createElement('br'));
          c.appendChild(el('span', null, (g.label && g.label.indexOf('\n') < 0 ? ' · ' : '') + g.text)); }
        chipsBox.appendChild(c);
      });
      body.appendChild(chipsBox);
    } else {
      body.appendChild(el('p', 'modal-note', isAr
        ? 'لم تُحدَّد أيام عيادة لهذا الطبيب بعد. أرسل طلبك وسيتواصل معك فريق الاستقبال لتحديد الموعد.'
        : 'Clinic days have not been set for this doctor yet. Send your request and our reception team will agree a time with you.'));
    }

    // the request form
    var form = el('form', 'modal-form');
    form.noValidate = true;

    function field(labelText, control) {
      var w = el('label', 'modal-field');
      w.appendChild(el('span', null, labelText));
      w.appendChild(control);
      return w;
    }

    var branchSel = el('select', null);
    branchSel.name = 'branch';
    mine.forEach(function (b) {
      var o = el('option', null, branchName(b));
      o.value = branchName(b);
      branchSel.appendChild(o);
    });
    if (mine.length > 1) form.appendChild(field(isAr ? 'الفرع' : 'Branch', branchSel));

    var daySel = el('select', null);
    daySel.name = 'day';
    var openDays = [];
    allHours.forEach(function (r) {
      if (!r || r.closed || !val(r.from)) return;
      var i = dayIndex(r.day !== undefined ? r.day : r.weekday, conv);
      var nm = isAr ? (val(r.day_ar) || val(r.day_en)) : (val(r.day_en) || val(r.day_ar));
      if (!nm) nm = dayName(i);
      openDays.push({ idx: i, name: nm, from: r.from, to: r.to });
    });
    if (openDays.length) {
      openDays.forEach(function (d) {
        var o = el('option', null, d.name + ' · ' + time(d.from) + ' – ' + time(d.to));
        o.value = String(d.idx);
        daySel.appendChild(o);
      });
      form.appendChild(field(isAr ? 'اليوم' : 'Day', daySel));

      var slotSel = el('select', null);
      slotSel.name = 'slot';
      function fillSlots() {
        slotSel.textContent = '';
        var d = openDays[daySel.selectedIndex] || openDays[0];
        slotsBetween(d.from, d.to).forEach(function (t) {
          var o = el('option', null, time(t));
          o.value = t;
          slotSel.appendChild(o);
        });
        if (!slotSel.options.length) {
          var o2 = el('option', null, isAr ? 'أي وقت' : 'Any time');
          o2.value = '';
          slotSel.appendChild(o2);
        }
      }
      fillSlots();
      daySel.addEventListener('change', fillSlots);
      form.appendChild(field(isAr ? 'الوقت' : 'Time', slotSel));
    }

    var nameIn = el('input', null); nameIn.type = 'text'; nameIn.name = 'name'; nameIn.required = true;
    nameIn.autocomplete = 'name';
    form.appendChild(field(isAr ? 'الاسم' : 'Your name', nameIn));

    var phoneIn = el('input', null); phoneIn.type = 'tel'; phoneIn.name = 'phone'; phoneIn.required = true;
    phoneIn.autocomplete = 'tel'; phoneIn.dir = 'ltr';
    form.appendChild(field(isAr ? 'رقم الموبايل' : 'Mobile number', phoneIn));

    var note = el('p', 'modal-note', isAr
      ? 'طلبك لا يؤكد الموعد تلقائيًا؛ يتصل بك فريق الاستقبال لتأكيد الوقت.'
      : 'A request does not confirm the appointment; our reception team calls you to confirm the time.');
    form.appendChild(note);

    var submit = el('button', 'btn btn-primary', isAr ? 'أرسل الطلب' : 'Send the request');
    submit.type = 'submit';
    form.appendChild(submit);

    var result = el('p', 'result');
    form.appendChild(result);

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var booking = document.body.getAttribute('data-ah-booking') || '';
      if (!booking) return;
      var chosen = openDays[daySel.selectedIndex] || null;
      var slot = slotSel ? slotSel.value : '';
      var parts = [];
      parts.push((isAr ? 'الطبيب: ' : 'Doctor: ') + doctorName(doc));
      if (spec) parts.push((isAr ? 'التخصص: ' : 'Specialty: ') + spec);
      parts.push((isAr ? 'الفرع: ' : 'Branch: ') + branchSel.value);
      if (chosen) parts.push((isAr ? 'اليوم: ' : 'Day: ') + chosen.name);
      if (slot) parts.push((isAr ? 'الوقت: ' : 'Time: ') + slot);
      var payload = {
        name: nameIn.value.trim(),
        phone: phoneIn.value.trim(),
        specialty: spec || '',
        preferred_date: chosen ? nextDateFor(chosen.idx, conv) : '',
        notes: parts.join(' | ')
      };
      if (!payload.name || !payload.phone) {
        result.className = 'result err';
        result.textContent = isAr ? 'الاسم ورقم الموبايل مطلوبان.' : 'Your name and mobile number are required.';
        return;
      }
      submit.disabled = true;
      var lbl = submit.textContent;
      submit.textContent = isAr ? 'جارٍ الإرسال…' : 'Sending…';
      fetch(booking, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(payload)
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (b) { return { status: res.status, body: b }; });
      }).then(function (r) {
        submit.disabled = false;
        submit.textContent = lbl;
        if (r.status >= 200 && r.status < 300) {
          var ref = r.body && r.body.id ? ' ' + (isAr ? 'رقم الطلب: ' : 'Request number: ') + r.body.id : '';
          result.className = 'result ok';
          result.textContent = (isAr
            ? 'تم إرسال طلبك. سيتواصل معك فريق الاستقبال لتأكيد الموعد.'
            : 'Your request has been sent. Our reception team will contact you to confirm.') + ref;
          form.querySelectorAll('input, select, button').forEach(function (f) { if (f !== submit) f.disabled = true; });
          submit.disabled = true;
        } else {
          result.className = 'result err';
          result.textContent = isAr
            ? 'تعذّر إرسال الطلب. اتصل بنا على 01040026961.'
            : 'We could not send the request. Call us on 01040026961.';
        }
      }).catch(function () {
        submit.disabled = false;
        submit.textContent = lbl;
        result.className = 'result err';
        result.textContent = isAr
          ? 'تعذّر إرسال الطلب. اتصل بنا على 01040026961.'
          : 'We could not send the request. Call us on 01040026961.';
      });
    });

    body.appendChild(form);
    card.appendChild(body);
    overlay.appendChild(card);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) closeBooking(); });
    document.body.appendChild(overlay);
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onEscKey);
    modal = overlay;
    closeBtn.focus();
  }

})();
