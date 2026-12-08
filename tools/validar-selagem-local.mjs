import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import { chromium } from '@playwright/test';

// This runner creates fixtures and injects failures: it must never target hosted data.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
assert.equal(url, 'http://127.0.0.1:54321', 'Use somente a stack Supabase local na porta 54321.');
assert(process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
const base = 'http://localhost:3002';
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const nonce = randomUUID().slice(0, 8);
const password = randomUUID() + 'Aa1!';
const emails = [`prof-${nonce}@example.test`, `outra-${nonce}@example.test`];
let checks = 0;
function passed(label) { checks++; console.log(`PASS ${label}`); }
function sql(text) { return execFileSync('docker', ['exec', '-i', 'supabase_db_mindhub-mvp', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'], { input: text, encoding: 'utf8' }); }
async function data(query) { const result = await query; assert.ifError(result.error); return result.data; }
async function makeUser(email) {
  const { data: result, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name: 'Paciente de teste', phone: '+5543999991234' } });
  assert.ifError(error); return result.user.id;
}
async function login(browser, email) {
  const context = await browser.newContext({ baseURL: base, timezoneId: 'America/Sao_Paulo', locale: 'pt-BR' });
  const page = await context.newPage();
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto('/entrar?next=/app');
  await page.getByLabel('E-mail', { exact: true }).fill(email);
  await page.locator('[name=password]').fill(password);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.waitForURL(u => u.pathname === '/app');
  return { context, page };
}
async function call(context, method, path, body, expected) {
  const response = await context.request[method](path, body === undefined ? {} : { data: body });
  assert.equal(response.status(), expected, `${method} ${path}: status ${response.status()}, esperado ${expected}`);
  return response.json();
}

const pageErrors = [];
let server, browser;
try {
  const professional = await makeUser(emails[0]);
  const other = await makeUser(emails[1]);
  for (const id of [professional, other]) {
    await data(admin.from('patient_profiles').delete().eq('user_id', id));
    await data(admin.from('profiles').update({ role: 'PSYCHOLOGIST', status: 'ACTIVE' }).eq('user_id', id));
    await data(admin.from('psychologist_profiles').insert({ user_id: id, professional_name: 'Profissional de teste', crp: id, public_slug: 'test-' + id, verification_status: 'VERIFIED' }));
  }
  const patients = await Promise.all([0, 1, 2].map(i => makeUser(`paciente-${i}-${nonce}@example.test`)));
  await data(admin.from('psychologist_patients').insert(patients.map(patient_id => ({ psychologist_id: professional, patient_id }))));
  await data(admin.from('availability_rules').insert(Array.from({ length: 7 }, (_, weekday) => ({ psychologist_id: professional, weekday, starts_at: '08:00', ends_at: '20:00', session_duration_minutes: 60 }))));
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--port', '3002'], {
    env: { ...process.env, APP_ENV: 'test', NEXT_PUBLIC_APP_URL: base, PSYCHOLOGIST_ALLOWLIST: emails.join(','), MINDHUB_MODO_ESSENCIAL: '1' },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let startup = '';
  const capture = chunk => { startup = (startup + chunk).slice(-4000); };
  server.stdout.on('data', capture); server.stderr.on('data', capture);
  for (let i = 0; i < 90; i++) {
    if (server.exitCode !== null) throw Error('Servidor local encerrou: ' + startup.replace(/https?:\/\/[^\s]+/g, '[URL]'));
    try { if ((await fetch(base + '/entrar')).ok) break; } catch {}
    if (i === 89) throw Error('Servidor local não iniciou.');
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  browser = await chromium.launch({ headless: true });
  const { context, page } = await login(browser, emails[0]);
  await page.goto('/app/pacientes');
  await page.getByText('3 paciente(s) encontrado(s)').waitFor();
  passed('login profissional e listagem pela interface');
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(Date.now() + 7 * 86400000));
  const at = hour => `${day}T${String(hour).padStart(2, '0')}:00:00-03:00`;
  const a = (await call(context, 'post', '/api/agenda', { patientId: patients[0], startsAt: at(9) }, 201)).appointment;
  assert.equal(a.origin, 'PSYCHOLOGIST_PANEL'); assert.equal(a.status, 'AGUARDANDO_SINAL'); assert.equal(a.expires_at, null);
  const events = await data(admin.from('appointment_events').select('actor_id').eq('appointment_id', a.id));
  assert.equal(events[0].actor_id, professional);
  passed('criação pela API registra autoria, origem e pendência sem expiração');
  const concurrent = await Promise.all(patients.slice(1).map(patientId => context.request.post('/api/agenda', { data: { patientId, startsAt: at(10) } })));
  assert.deepEqual(concurrent.map(r => r.status()).sort(), [201, 409]);
  passed('duas requisições simultâneas: somente uma reserva ocupa o horário');
  await call(context, 'post', `/api/appointments/${a.id}/manage`, { action: 'CONFIRM' }, 409);
  let updated = (await call(context, 'post', `/api/appointments/${a.id}/manage`, { action: 'PAYMENT', amount: 75 }, 200)).appointment;
  assert.equal(updated.status, 'AGUARDANDO_SINAL');
  updated = (await call(context, 'post', `/api/appointments/${a.id}/manage`, { action: 'CONFIRM' }, 200)).appointment;
  assert.equal(updated.status, 'CONFIRMADO');
  passed('recebimento separado de confirmação explícita');
  await call(context, 'post', `/api/patients/${patients[0]}/deactivate`, {}, 200);
  await call(context, 'post', `/api/appointments/${a.id}/manage`, { action: 'RESCHEDULE', startsAt: at(11) }, 409);
  const unchanged = await data(admin.from('appointments').select('starts_at,status').eq('id', a.id).single());
  assert.equal(unchanged.starts_at, a.starts_at); assert.equal(unchanged.status, 'CONFIRMADO');
  assert.equal((await data(admin.from('profiles').select('status').eq('user_id', patients[0]).single())).status, 'ACTIVE');
  const audit = await data(admin.from('audit_logs').select('action').eq('actor_id', professional).eq('action', 'PATIENT_DEACTIVATED'));
  assert.equal(audit.length, 1);
  await call(context, 'post', `/api/patients/${patients[0]}/reactivate`, {}, 200);
  updated = (await call(context, 'post', `/api/appointments/${a.id}/manage`, { action: 'RESCHEDULE', startsAt: at(11) }, 200)).appointment;
  assert.equal(updated.id, a.id); assert.equal(Number(updated.paid_amount), 75); assert.equal(updated.status, 'AGUARDANDO_SINAL');
  passed('inativação conserva conta, impede remarcação e gera histórico; reativação libera');
  await page.goto('/app/agendamentos/' + a.id);
  const slotRequest = page.waitForResponse(r => new URL(r.url()).pathname.includes('/slots'));
  await page.getByRole('button', { name: 'Remarcar', exact: true }).click();
  const slotResponse = await slotRequest;
  assert.equal(new URL(slotResponse.url()).pathname, `/api/public/psychologists/test-${professional}/slots`);
  assert.equal(slotResponse.status(), 200);
  const dayLabel = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', timeZone: 'America/Sao_Paulo' }).format(new Date(day + 'T12:00:00Z'));
  await page.getByRole('button', { name: dayLabel, exact: true }).click();
  await page.getByRole('button', { name: '12:00', exact: true }).click();
  const rescheduleResponse = page.waitForResponse(r => new URL(r.url()).pathname === `/api/appointments/${a.id}/manage`);
  await page.getByRole('button', { name: 'Confirmar remarcação', exact: true }).click();
  assert.equal((await rescheduleResponse).status(), 200);
  assert.equal((await data(admin.from('appointments').select('starts_at').eq('id', a.id).single())).starts_at, new Date(at(12)).toISOString().replace('.000Z', '+00:00'));
  passed('remarcação pela interface usa a agenda da profissional do atendimento');
  await call(context, 'patch', `/api/patients/${patients[0]}`, { birthDate: '1995-05-12' }, 200);
  await page.goto('/app/pacientes/' + patients[0]);
  await page.getByLabel('Data de nascimento').fill('');
  await page.getByRole('button', { name: 'Salvar dados' }).click();
  await page.getByText('Dados do paciente atualizados.').waitFor();
  assert.equal((await data(admin.from('patient_profiles').select('birth_date').eq('user_id', patients[0]).single())).birth_date, null);
  passed('limpar nascimento pela interface persiste no banco');
  const otherSession = await login(browser, emails[1]);
  await call(otherSession.context, 'get', `/api/patients/${patients[0]}`, undefined, 404);
  await call(otherSession.context, 'patch', `/api/patients/${patients[0]}`, { name: 'Nome Indevido' }, 404);
  await call(otherSession.context, 'post', `/api/patients/${patients[0]}/deactivate`, {}, 404);
  await call(otherSession.context, 'post', `/api/appointments/${a.id}/manage`, { action: 'CANCEL' }, 404);
  passed('segunda profissional não lê, edita, inativa nem cancela dados alheios');
  await call(context, 'post', `/api/patients/${patients[0]}/notes`, { content: 'Observação administrativa de teste.' }, 201);
  const notes = await call(context, 'get', `/api/patients/${patients[0]}/notes`, undefined, 200);
  assert.equal(notes.notes.length, 1);
  await call(otherSession.context, 'get', `/api/patients/${patients[0]}/notes`, undefined, 404);
  passed('observação administrativa vinculada e isolada');
  updated = (await call(context, 'post', `/api/appointments/${a.id}/manage`, { action: 'CANCEL' }, 200)).appointment;
  assert.equal(updated.refund_status, 'PENDING');
  updated = (await call(context, 'post', `/api/appointments/${a.id}/manage`, { action: 'REFUND' }, 200)).appointment;
  assert.equal(updated.refund_status, 'COMPLETED');
  passed('cancelamento e registro explícito de devolução externa');
  for (const [i, action, status] of [[0, 'COMPLETE', 'REALIZADO'], [1, 'NO_SHOW', 'NO_SHOW']]) {
    const booked = (await call(context, 'post', '/api/agenda', { patientId: patients[i], startsAt: at(13 + i) }, 201)).appointment;
    await call(context, 'post', `/api/appointments/${booked.id}/manage`, { action: 'PAYMENT', amount: 75 }, 200);
    await call(context, 'post', `/api/appointments/${booked.id}/manage`, { action: 'CONFIRM' }, 200);
    await call(context, 'post', `/api/appointments/${booked.id}/manage`, { action }, 409);
    await data(admin.from('appointments').update({ starts_at: new Date(Date.now() - (6 - i * 2) * 3600000).toISOString(), ends_at: new Date(Date.now() - (5 - i * 2) * 3600000).toISOString() }).eq('id', booked.id));
    assert.equal((await call(context, 'post', `/api/appointments/${booked.id}/manage`, { action }, 200)).appointment.status, status);
  }
  passed('realizado e ausência recusados antes do término e aceitos depois');
  const invite = { name: 'Convite de Teste', email: `convite-${nonce}@example.test`, phone: '43999991234', birthDate: '1995-05-12' };
  sql("create function public.seal_test_fail_invitation() returns trigger language plpgsql set search_path='' as $$ begin if new.action='PATIENT_CREATED' then raise exception 'FORCED_AUDIT_FAILURE'; end if; return new; end $$; create trigger seal_test_invitation before insert on public.audit_logs for each row execute function public.seal_test_fail_invitation();");
  try {
    await call(context, 'post', '/api/patients', invite, 503);
    const { data: users, error } = await admin.auth.admin.listUsers(); assert.ifError(error);
    const pending = users.users.find(u => u.email === invite.email); assert(pending);
    assert.equal((await data(admin.from('psychologist_patients').select('id').eq('patient_id', pending.id))).length, 0);
  } finally { sql('drop trigger seal_test_invitation on public.audit_logs; drop function public.seal_test_fail_invitation();'); }
  const invited = await call(context, 'post', '/api/patients', invite, 201);
  assert.equal(invited.invitationSent, true);
  passed('falha após convite não cria vínculo parcial; repetição conclui sem recriar conta');
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: 'invite', email: invite.email }); assert.ifError(linkError);
  const invitedClient = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: otpError } = await invitedClient.auth.verifyOtp({ type: 'invite', token_hash: link.properties.hashed_token }); assert.ifError(otpError);
  const { error: passwordError } = await invitedClient.auth.updateUser({ password }); assert.ifError(passwordError);
  const patientContext = await browser.newContext({ baseURL: base });
  const patientPage = await patientContext.newPage();
  await patientPage.goto('/entrar'); await patientPage.getByLabel('E-mail', { exact: true }).fill(invite.email);
  await patientPage.locator('[name=password]').fill(password); await patientPage.getByRole('button', { name: 'Entrar', exact: true }).click();
  await patientPage.waitForURL(u => u.pathname === '/hub');
  passed('ativação do convite via Auth e login do paciente pela interface');
  assert.deepEqual(pageErrors, []); passed('nenhuma exceção JavaScript nas páginas acompanhadas');
  console.log(JSON.stringify({ checks, passed: checks, target: 'local', finishedAt: new Date().toISOString() }));
} finally {
  await browser?.close();
  if (server?.pid) { if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore' }); else server.kill(); }
}
