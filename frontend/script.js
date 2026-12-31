const samples = {
  low: {
    person_age: 30,
    person_income: 100000,
    person_home_ownership: "OWN",
    person_emp_length: 8,
    loan_intent: "EDUCATION",
    loan_grade: "A",
    loan_amnt: 5000,
    loan_int_rate: 7.5,
    cb_person_default_on_file: "N",
    cb_person_cred_hist_length: 8
  },

  medium: {
    person_age: 26,
    person_income: 55000,
    person_home_ownership: "RENT",
    person_emp_length: 3,
    loan_intent: "PERSONAL",
    loan_grade: "C",
    loan_amnt: 12000,
    loan_int_rate: 13.5,
    cb_person_default_on_file: "N",
    cb_person_cred_hist_length: 4
  },

  high: {
    person_age: 22,
    person_income: 25000,
    person_home_ownership: "RENT",
    person_emp_length: 0.5,
    loan_intent: "MEDICAL",
    loan_grade: "G",
    loan_amnt: 10000,
    loan_int_rate: 19.5,
    cb_person_default_on_file: "Y",
    cb_person_cred_hist_length: 3
  }
};

const $ = selector => document.querySelector(selector);
const form = $('#loan-form');
const fields = form.elements;
const steps = [...document.querySelectorAll('[data-step]')];
const pages = [...form.querySelectorAll('fieldset')];
const pct = n => n.toLocaleString('en-IN', {maximumFractionDigits: 2}) + '%';
const money = n => n > 0 ? '₹' + n.toLocaleString('en-IN',{maximumFractionDigits:2}) : '—';
const selected = el => el.selectedOptions[0].textContent;
let page = 0;
let pending;

function update() {
  const amount = fields.loan_amnt.valueAsNumber;
  const income = fields.person_income.valueAsNumber;
  const rate = fields.loan_int_rate.valueAsNumber;
  const ratio = amount > 0 && income > 0 ? amount / income : NaN;
  $('#total').textContent = money(amount);
  $('#income').textContent = money(income);
  $('#rate').textContent = rate > 0 && rate <= 100 ? pct(rate) : '—';
  $('#purpose').textContent = selected(fields.loan_intent);
  $('#ratio').textContent = !Number.isFinite(ratio) ? '—' : ratio < .0001 ? '<0.01%' : pct(ratio * 100);
  $('.track div').style.width = (Number.isFinite(ratio) ? Math.min(100,ratio*100) : 0) + '%';
  $('#review').textContent = 'Age ' + fields.person_age.value + ' · ' + selected(fields.person_home_ownership) +
    ' · ' + fields.person_emp_length.value + ' years employed · Grade ' + fields.loan_grade.value;
  return ratio;
}

function cancel() {
  pending?.abort();
  pending = null;
  $('#next').disabled = false;
  $('#next').textContent = page === 2 ? 'Assess risk' : 'Continue';
  $('#error').textContent = '';
  $('#result').hidden = true;
  form.hidden = false;
}

function show(index, focus = true) {
  page = index;
  cancel();
  pages.forEach((node,i) => {
    node.hidden = i !== page;
    steps[i].setAttribute('aria-current', i === page ? 'step' : 'false');
    steps[i].classList.toggle('done', i < page);
    steps[i].firstElementChild.textContent = i < page ? '✓' : i+1;
  });
  $('#back').hidden = page === 0;
  $('#reset').hidden = page !== 0;
  update();
  if (focus) {
    pages[index].querySelector('input').focus({preventScroll:true});
    if ($('.application').getBoundingClientRect().top < 0 || innerWidth < 780)
      $('.application').scrollIntoView({block:'start'});
  }
}

function validate(until) {
  for (let i=0; i<until; ++i) {
    for (const el of pages[i].querySelectorAll('input')) {
      el.setCustomValidity('');
      if (el.validity.valid && ['person_emp_length','cb_person_cred_hist_length'].includes(el.name)
          && el.valueAsNumber > fields.person_age.valueAsNumber) {
        el.setCustomValidity('Years cannot exceed the borrower’s age.');
      }
      if (!el.validity.valid) {
        if (page !== i || form.hidden) show(i);
        el.reportValidity();
        return false;
      }
    }
  }
  return true;
}

function load(profile) {
  for (const [key,value] of Object.entries(profile)) fields[key].value = value;
  for (const input of form.querySelectorAll('input')) input.setCustomValidity('');
  show(0);
}
steps.forEach((btn,i) => btn.onclick = () => {
  if (i <= page || validate(i)) show(i);
});
$('#back').onclick = () => show(page-1);
$('#edit').onclick = () => show(0);
$('#reset').onclick = $('#restart').onclick = () => load(samples.low);
form.oninput = event => {
  if (event.target.setCustomValidity) event.target.setCustomValidity('');
  cancel();
  update();
};

function display(data) {
  const {default_probability:p, threshold:t, default_prediction:label} = data;
  if (![p,t].every(v=>Number.isFinite(v) && v>=0 && v<=1) || ![0,1].includes(label))
    throw new Error('Unexpected prediction response.');
  $('#classification').textContent = label ? 'Higher default risk' : 'Lower default risk';
  $('#probability').textContent = pct(p*100);
  $('#threshold').textContent = 'Model threshold ' + pct(t*100);
  $('.gauge i').style.width = p*100 + '%';
  $('.gauge b').style.left = t*100 + '%';
  $('#result').classList.toggle('higher', Boolean(label));
  $('#meaning').textContent = 'The estimate is ' + (label ? 'at or above' : 'below') +
    ' the model threshold. This is a simulation, not a loan approval or rejection.';
  form.hidden = true;
  $('#result').hidden = false;
  $('#result').focus();
}

form.onsubmit = async event => {
  event.preventDefault();
  if (pending || !validate(page+1)) return;
  if (page<2) return show(page+1);
  const payload = Object.fromEntries(new FormData(form));
  for (const el of form.querySelectorAll('input')) payload[el.name] = el.valueAsNumber;
  payload.loan_percent_income = update();
  if (!(payload.loan_percent_income>0 && Number.isFinite(payload.loan_percent_income))) {
    $('#error').textContent = 'Please check the loan amount and income.';
    return;
  }
  const request = pending = new AbortController();
  const timer = setTimeout(()=>request.abort(),90000);
  $('#next').disabled = true;
  $('#next').textContent = 'Assessing…';
  $('#error').textContent = '';
  try {
    const response = await fetch('/predict', {
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(payload),signal:request.signal
    });
    if (!response.ok) throw new Error(String(response.status));
    const result = await response.json();
    if (pending === request) display(result);
  } catch (error) {
    if (pending === request) $('#error').textContent = error.message === '422'
      ? 'Check the submitted values and try again.'
      : 'Could not reach the prediction service. Your entries are still here. Please try again.';
  } finally {
    clearTimeout(timer);
    if (pending === request) {
      pending = null;
      $('#next').disabled = false;
      $('#next').textContent = $('#error').textContent ? 'Try again' : 'Assess risk';
    }
  }
};

const dialog = $('dialog');
for (const btn of document.querySelectorAll('[data-open]')) btn.onclick = () => {
  const id = btn.dataset.open;
  $('#dialogtitle').textContent = btn.textContent;
  for (const part of ['guide','faq','samples'])
    $('#'+part).hidden = id !== part && !(id==='help' && part!=='samples');
  dialog.showModal();
  dialog.scrollTop = 0;
};
$('#close').onclick = () => dialog.close();
for (const btn of document.querySelectorAll('[data-sample]')) btn.onclick = () => {
  dialog.close();
  load(samples[btn.dataset.sample]);
};
show(0,false);
