// Arab Health sites — menu toggle + appointment request form
(function () {
  var toggle = document.querySelector('.menu-toggle');
  var nav = document.getElementById('site-nav');
  if (toggle && nav) {
    toggle.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  var form = document.getElementById('booking-form');
  if (!form) return;

  var endpoint = form.getAttribute('data-endpoint');
  var ok = document.getElementById('result-ok');
  var err = document.getElementById('result-err');
  var btn = form.querySelector('button[type=submit]');
  var isAr = document.documentElement.lang === 'ar';

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (ok) ok.className = 'result';
    if (err) err.className = 'result';

    var data = {
      name: form.name.value.trim(),
      phone: form.phone.value.trim()
    };
    var specialty = form.specialty.value;
    var day = form.day.value;
    var slot = form.slot.value;
    var message = form.message.value.trim();

    var parts = [];
    if (specialty) parts.push((isAr ? 'التخصص: ' : 'Specialty: ') + specialty);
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
})();
