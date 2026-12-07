import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { scryptSync } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

// O banco de teste precisa estar definido antes de carregar o app.
const pasta = mkdtempSync(join(tmpdir(), 'nucleo-teste-'));
process.env.ARQUIVO_BANCO = join(pasta, 'teste.db');

const { app } = await import('../src/app.js');
const { db, migracoes } = await import('../src/banco.js');
const { default: Database } = await import('better-sqlite3');
const { hoje, lerDinheiro, mesAtual, mesesEntre, moeda, somarMeses } = await import('../src/formato.js');
const { mesesEmAtraso } = await import('../src/consultas.js');
const { gerarCsv } = await import('../src/rotas/exportar.js');

let servidor;
let base;

// Cada "navegador" guarda os próprios cookies, para testar várias pessoas ao mesmo tempo.
function navegador() {
  const cookies = new Map();
  async function pedir(caminho, corpo) {
    const resposta = await fetch(base + caminho, {
      method: corpo ? 'POST' : 'GET',
      redirect: 'manual',
      headers: {
        cookie: [...cookies].map(([nome, valor]) => `${nome}=${valor}`).join('; '),
        ...(corpo ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
      },
      body: corpo ? new URLSearchParams(corpo).toString() : undefined,
    });
    for (const cookie of resposta.headers.getSetCookie()) {
      const [par] = cookie.split(';');
      const separador = par.indexOf('=');
      cookies.set(par.slice(0, separador), par.slice(separador + 1));
    }
    return resposta;
  }
  pedir.cookies = cookies;
  return pedir;
}

const pedir = navegador();
const cookies = pedir.cookies;

function codigoNaPagina(html) {
  return html.match(/class="codigo"[^>]*>([A-Z0-9-]+)</)?.[1];
}

function senhaTemporariaNaPagina(html) {
  return html.match(/class="codigo codigo-inline">([a-z0-9]+)</)?.[1];
}

const ADMIN = { usuario: 'coordenacao', senha: 'senha-de-teste' };
let codigoAdmin;

before(async () => {
  await new Promise((resolver) => {
    servidor = app.listen(0, resolver);
  });
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(() => {
  servidor.close();
  db.close();
  rmSync(pasta, { recursive: true, force: true });
});

test('lerDinheiro entende os formatos usados no Brasil', () => {
  assert.equal(lerDinheiro('60'), 6000);
  assert.equal(lerDinheiro('60,5'), 6050);
  assert.equal(lerDinheiro('1.234,56'), 123456);
  assert.equal(lerDinheiro('R$ 60,00'), 6000);
  assert.equal(lerDinheiro('60.50'), 6050);
  assert.equal(lerDinheiro('1.000'), 100000);
  assert.equal(lerDinheiro(''), null);
  assert.ok(Number.isNaN(lerDinheiro('abc')));
  assert.ok(Number.isNaN(lerDinheiro('-5')));
});

test('contas de meses atravessam a virada do ano', () => {
  assert.equal(somarMeses('2026-01', -1), '2025-12');
  assert.equal(somarMeses('2026-12', 1), '2027-01');
  assert.deepEqual(mesesEntre('2025-11', '2026-02'), ['2025-11', '2025-12', '2026-01', '2026-02']);
  assert.deepEqual(mesesEntre('2026-03', '2026-02'), []);
});

test('mês corrente não conta como atraso; meses vencidos sem pagamento contam', () => {
  const pagos = new Set(['2026-09']);
  assert.deepEqual(mesesEmAtraso('2026-08', pagos, '2026-11'), ['2026-08', '2026-10']);
  assert.deepEqual(mesesEmAtraso('2026-11', new Set(), '2026-11'), []);
});

test('CSV protege contra fórmulas sem afetar números negativos', () => {
  const csv = gerarCsv(['A', 'B'], [['=SOMA(1)', '-100,00'], ['com;ponto', null]]);
  assert.ok(csv.startsWith('﻿A;B\r\n'));
  assert.ok(csv.includes(`'=SOMA(1);-100,00`));
  assert.ok(csv.includes('"com;ponto";'));
});

test('sem usuário cadastrado, o sistema pede o primeiro acesso', async () => {
  assert.equal((await pedir('/')).headers.get('location'), '/entrar');
  assert.equal((await pedir('/entrar')).headers.get('location'), '/primeiro-acesso');
});

test('primeiro acesso recusa dados ruins, cria o administrador e mostra o código de recuperação', async () => {
  const base = { nome: 'Coordenação', usuario: ADMIN.usuario, senha: ADMIN.senha, confirmacao: ADMIN.senha };
  assert.equal((await pedir('/primeiro-acesso', { ...base, senha: 'curta', confirmacao: 'curta' })).status, 400);
  assert.equal((await pedir('/primeiro-acesso', { ...base, usuario: 'com espaço' })).status, 400);
  assert.equal((await pedir('/primeiro-acesso', { ...base, nome: '' })).status, 400);

  const resposta = await pedir('/primeiro-acesso', { ...base, usuario: ' Coordenacao ' });
  assert.equal(resposta.status, 200);
  assert.equal(resposta.headers.get('cache-control'), 'no-store');
  codigoAdmin = codigoNaPagina(await resposta.text());
  assert.match(codigoAdmin, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);

  const usuario = db.prepare('SELECT * FROM usuarios').get();
  assert.equal(usuario.usuario, 'coordenacao');
  assert.equal(usuario.administrador, 1);
  assert.ok(!usuario.recuperacao.includes(codigoAdmin.replace(/-/g, '')), 'o código não fica guardado em texto');
  assert.equal((await pedir('/')).status, 200);
  assert.equal((await pedir('/primeiro-acesso')).headers.get('location'), '/entrar');
});

test('resultado do evento soma receitas e doações e desconta despesas', async () => {
  const criado = await pedir('/eventos', { nome: 'Seresta teste', tipo: 'proprio', status: 'realizado', valor_ingresso: '60,00' });
  const local = criado.headers.get('location');
  const id = local.split('/').pop();

  await pedir(`/eventos/${id}/ingressos`, { quantidade: '10', data: hoje() });
  await pedir(`/eventos/${id}/lancamentos`, { tipo: 'despesa', descricao: 'Som', valor: '100,00', data: hoje() });
  await pedir('/doacoes', { data: hoje(), tipo: 'dinheiro', valor: '50', origem: 'evento', evento_id: id });

  const pagina = await (await pedir(local)).text();
  assert.ok(pagina.includes(moeda(55000)), 'resultado esperado de R$ 550,00');
});

test('lançamento inválido não é salvo', async () => {
  const { id } = db.prepare('SELECT id FROM eventos LIMIT 1').get();
  const antes = db.prepare('SELECT COUNT(*) AS n FROM lancamentos').get().n;
  await pedir(`/eventos/${id}/lancamentos`, { tipo: 'despesa', descricao: 'Sem valor', valor: 'abc', data: hoje() });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM lancamentos').get().n, antes);
});

test('sócio: atraso, "Marcar pago" e pagamento repetido', async () => {
  const mes = mesAtual();
  const inicio = somarMeses(mes, -2);
  const criado = await pedir('/socios', {
    nome: 'Sócio Teste', valor_mensal: '20,00', forma: 'cobrador', cobrador: 'Fulano', inicio, ativo: '1',
  });
  const id = criado.headers.get('location').split('/').pop();

  let pagina = await (await pedir(`/socios/${id}`)).text();
  assert.ok(pagina.includes('Meses em atraso (2)'));

  await pedir(`/socios/${id}/pagamentos`, { competencia: inicio });
  const pagamento = db.prepare('SELECT * FROM pagamentos_socios WHERE socio_id = ?').get(id);
  assert.equal(pagamento.valor_centavos, 2000);
  assert.equal(pagamento.data_pagamento, hoje());

  await pedir(`/socios/${id}/pagamentos`, { competencia: inicio, valor: '99,00' });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM pagamentos_socios WHERE socio_id = ?').get(id).n, 1);

  pagina = await (await pedir(`/socios/${id}`)).text();
  assert.ok(pagina.includes('Meses em atraso (1)'));
});

test('cobrador é obrigatório quando a forma é cobrador', async () => {
  const resposta = await pedir('/socios', { nome: 'X', valor_mensal: '10', forma: 'cobrador', inicio: mesAtual(), ativo: '1' });
  assert.equal(resposta.status, 400);
});

test('doação de alimentos exige descrição e não guarda valor', async () => {
  const semDescricao = await pedir('/doacoes', { data: hoje(), tipo: 'alimentos', origem: 'pessoa' });
  assert.equal(semDescricao.status, 400);
  await pedir('/doacoes', { data: hoje(), tipo: 'alimentos', descricao: '5 kg de arroz', valor: '30', origem: 'pessoa' });
  const doacao = db.prepare(`SELECT * FROM doacoes WHERE descricao = '5 kg de arroz'`).get();
  assert.equal(doacao.valor_centavos, null);
});

test('conteúdo digitado é escapado no HTML', async () => {
  const criado = await pedir('/parceiros', { nome: '<script>alert(1)</script>', categoria: 'parceiro' });
  assert.equal(criado.status, 302);
  const pagina = await (await pedir('/parceiros')).text();
  assert.ok(!pagina.includes('<script>alert(1)</script>'));
  assert.ok(pagina.includes('&lt;script&gt;'));
});

test('exportações respondem CSV, e relatório inexistente dá 404', async () => {
  for (const relatorio of ['eventos', 'parceiros', 'socios', 'mensalidades', 'doacoes']) {
    const resposta = await pedir(`/exportar/${relatorio}.csv`);
    assert.equal(resposta.status, 200, relatorio);
    assert.match(resposta.headers.get('content-type'), /text\/csv/);
  }
  assert.equal((await pedir('/exportar/constructor.csv')).status, 404);
});

test('backup baixa um banco SQLite válido', async () => {
  const resposta = await pedir('/conta/backup');
  assert.equal(resposta.status, 200);
  const bytes = Buffer.from(await resposta.arrayBuffer());
  assert.equal(bytes.subarray(0, 15).toString(), 'SQLite format 3');
});

test('redirecionamento para fora do sistema é ignorado', async () => {
  const { id } = db.prepare('SELECT id FROM socios LIMIT 1').get();
  const resposta = await pedir(`/socios/${id}/pagamentos`, { competencia: mesAtual(), voltar: '//site-externo.com' });
  assert.equal(resposta.headers.get('location'), `/socios/${id}`);
});

test('administrador cadastra pessoa, que cria a própria senha no primeiro acesso', async () => {
  const criado = await pedir('/usuarios', { nome: 'Maria', usuario: 'maria', administrador: '0' });
  assert.equal(criado.status, 200);
  const temporaria = senhaTemporariaNaPagina(await criado.text());
  assert.ok(temporaria?.length >= 8);
  assert.equal((await pedir('/usuarios', { nome: 'Outra', usuario: 'MARIA' })).status, 400, 'usuário repetido');

  const maria = navegador();
  assert.equal((await maria('/entrar', { usuario: 'maria', senha: temporaria })).headers.get('location'), '/trocar-senha');
  assert.equal((await maria('/eventos')).headers.get('location'), '/trocar-senha');
  assert.equal((await maria('/trocar-senha', { senha: temporaria, confirmacao: temporaria })).status, 400);
  const trocada = await maria('/trocar-senha', { senha: 'senha-da-maria', confirmacao: 'senha-da-maria' });
  assert.equal(trocada.status, 200);
  assert.ok(codigoNaPagina(await trocada.text()));
  assert.equal((await maria('/eventos')).status, 200);
});

test('quem é da equipe não abre usuários nem baixa a cópia de segurança', async () => {
  const maria = navegador();
  await maria('/entrar', { usuario: 'maria', senha: 'senha-da-maria' });
  assert.equal((await maria('/usuarios')).status, 403);
  assert.equal((await maria('/usuarios', { nome: 'X', usuario: 'xxx' })).status, 403);
  assert.equal((await maria('/conta/backup')).status, 403);
  assert.equal((await maria('/exportar/eventos.csv')).status, 200);
  assert.ok(!(await (await maria('/')).text()).includes('href="/usuarios"'));
});

test('código de recuperação troca a senha uma vez só', async () => {
  const visitante = navegador();
  const nova = { senha: 'nova-senha-admin', confirmacao: 'nova-senha-admin' };
  const errado = await visitante('/recuperar-senha', { usuario: ADMIN.usuario, codigo: 'AAAA-BBBB-CCCC', ...nova });
  assert.equal(errado.status, 401);
  const inexistente = await visitante('/recuperar-senha', { usuario: 'ninguem', codigo: codigoAdmin, ...nova });
  assert.equal(inexistente.status, 401);

  const certo = await visitante('/recuperar-senha', { usuario: ADMIN.usuario, codigo: codigoAdmin.toLowerCase(), ...nova });
  assert.equal(certo.status, 200);
  const novoCodigo = codigoNaPagina(await certo.text());
  assert.ok(novoCodigo && novoCodigo !== codigoAdmin);
  assert.equal((await visitante('/')).status, 200);

  const repetido = await navegador()('/recuperar-senha', { usuario: ADMIN.usuario, codigo: codigoAdmin, ...nova });
  assert.equal(repetido.status, 401);

  // A troca de senha encerra a sessão antiga do administrador.
  assert.equal((await pedir('/')).headers.get('location'), '/entrar');
  assert.equal((await pedir('/entrar', { usuario: ADMIN.usuario, senha: ADMIN.senha })).status, 401);
  ADMIN.senha = nova.senha;
  codigoAdmin = novoCodigo;
  assert.equal((await pedir('/entrar', { usuario: ADMIN.usuario, senha: ADMIN.senha })).headers.get('location'), '/');
});

test('administrador redefine senha e desativa; o único administrador não se tranca para fora', async () => {
  const maria = navegador();
  await maria('/entrar', { usuario: 'maria', senha: 'senha-da-maria' });
  const { id: idMaria } = db.prepare(`SELECT id FROM usuarios WHERE usuario = 'maria'`).get();
  const { id: idAdmin } = db.prepare(`SELECT id FROM usuarios WHERE usuario = ?`).get(ADMIN.usuario);

  const redefinida = await pedir(`/usuarios/${idMaria}/redefinir-senha`, {});
  const temporaria = senhaTemporariaNaPagina(await redefinida.text());
  assert.equal((await maria('/')).headers.get('location'), '/entrar', 'sessão antiga da Maria caiu');
  assert.equal((await maria('/entrar', { usuario: 'maria', senha: 'senha-da-maria' })).status, 401);
  assert.equal((await maria('/entrar', { usuario: 'maria', senha: temporaria })).headers.get('location'), '/trocar-senha');

  await pedir(`/usuarios/${idMaria}`, { nome: 'Maria', usuario: 'maria' });
  assert.equal(db.prepare('SELECT ativo FROM usuarios WHERE id = ?').get(idMaria).ativo, 0);
  assert.equal((await maria('/trocar-senha')).headers.get('location'), '/entrar');
  assert.equal((await maria('/entrar', { usuario: 'maria', senha: temporaria })).status, 401);

  // Os campos de perfil e ativo são ignorados para a própria conta.
  await pedir(`/usuarios/${idAdmin}`, { nome: 'Coordenação', usuario: ADMIN.usuario });
  const admin = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(idAdmin);
  assert.equal(admin.ativo, 1);
  assert.equal(admin.administrador, 1);
  assert.equal((await pedir(`/usuarios/${idAdmin}/redefinir-senha`, {})).headers.get('location'), '/usuarios');
});

test('cartaz: abre com os dados do evento, salva textos e foto e recusa foto inválida', async () => {
  const criado = await pedir('/eventos', {
    nome: 'Seresta das Flores', tipo: 'proprio', status: 'planejado', data: '2026-09-19', local: 'Clube', valor_ingresso: '60',
  });
  const id = criado.headers.get('location').split('/').pop();

  let pagina = await (await pedir(`/eventos/${id}/cartaz`)).text();
  assert.ok(pagina.includes('Sábado, 19 de setembro'));
  assert.ok(pagina.includes(moeda(6000)));
  assert.ok(pagina.includes('Ainda não salvo'));

  // Foto acima do limite normal de formulário (100 KB) precisa passar nesta rota.
  const foto = `data:image/jpeg;base64,${Buffer.alloc(300 * 1024, 7).toString('base64')}`;
  const salvo = await pedir(`/eventos/${id}/cartaz`, {
    formato: 'story', tema: 'amarelo', titulo: '  Seresta <b>das Flores</b>  ', horario: '20h', foto, foto_posicao: 'topo',
    chamada: 'x'.repeat(500),
  });
  assert.equal(salvo.headers.get('location'), `/eventos/${id}/cartaz`);
  const dados = JSON.parse(db.prepare('SELECT dados FROM cartazes WHERE evento_id = ?').get(id).dados);
  assert.equal(dados.formato, 'story');
  assert.equal(dados.titulo, 'Seresta <b>das Flores</b>');
  assert.equal(dados.chamada.length, 50);
  assert.equal(dados.foto, foto);
  pagina = await (await pedir(`/eventos/${id}/cartaz`)).text();
  assert.ok(pagina.includes('Seresta &lt;b&gt;das Flores&lt;/b&gt;'));
  assert.ok(pagina.includes('Mostrando o cartaz salvo'));

  await pedir(`/eventos/${id}/cartaz`, { formato: 'pôster', tema: 'roxo', foto: 'javascript:alert(1)' });
  const recusado = JSON.parse(db.prepare('SELECT dados FROM cartazes WHERE evento_id = ?').get(id).dados);
  assert.equal(recusado.formato, 'quadrado');
  assert.equal(recusado.tema, 'azul');
  assert.equal(recusado.foto, '');

  const anonimo = await navegador()(`/eventos/${id}/cartaz`, { foto });
  assert.equal(anonimo.headers.get('location'), '/entrar');
  assert.equal((await pedir('/eventos/99999/cartaz')).status, 404);
});

test('senha única da versão anterior vira o usuário admin', () => {
  const pastaAntiga = mkdtempSync(join(tmpdir(), 'nucleo-antigo-'));
  const arquivo = join(pastaAntiga, 'antigo.db');
  const antigo = new Database(arquivo);
  antigo.exec(migracoes[0]);
  antigo.pragma('user_version = 1');
  const sal = 'abcd';
  antigo.prepare('INSERT INTO configuracoes VALUES (?, ?), (?, ?)')
    .run('senha_sal', sal, 'senha_hash', scryptSync('senha-antiga', sal, 64).toString('hex'));
  antigo.close();

  const codigo = `
    const { autenticar } = await import('./src/auth.js');
    const { lerConfiguracao } = await import('./src/banco.js');
    console.log(JSON.stringify({ ok: Boolean(autenticar('admin', 'senha-antiga')), resto: lerConfiguracao('senha_hash') }));
  `;
  const saida = execFileSync(process.execPath, ['--input-type=module', '-e', codigo], {
    env: { ...process.env, ARQUIVO_BANCO: arquivo },
    encoding: 'utf8',
  });
  assert.deepEqual(JSON.parse(saida), { ok: true, resto: null });
  rmSync(pastaAntiga, { recursive: true, force: true });
});

test('depois de sair, as páginas voltam a exigir login e senha errada é recusada', async () => {
  await pedir('/sair', {});
  cookies.clear();
  assert.equal((await pedir('/socios')).headers.get('location'), '/entrar');
  assert.equal((await pedir('/entrar', { usuario: ADMIN.usuario, senha: 'errada-errada' })).status, 401);
  assert.equal((await pedir('/entrar', { usuario: ADMIN.usuario, senha: ADMIN.senha })).headers.get('location'), '/');
  await pedir('/sair', {});
  for (let i = 0; i < 10; i += 1) await pedir('/entrar', { usuario: ADMIN.usuario, senha: 'errada-errada' });
  assert.equal((await pedir('/entrar', { usuario: ADMIN.usuario, senha: ADMIN.senha })).status, 429);
});
