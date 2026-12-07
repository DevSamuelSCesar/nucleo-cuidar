import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Router } from 'express';
import { db } from '../banco.js';
import {
  autenticar,
  conferirCodigoRecuperacao,
  criarUsuario,
  definirSenha,
  erroNaNovaSenha,
  erroNoUsuario,
  exigirAdministrador,
  exigirLogin,
  exigirSenhaPropria,
  existeUsuario,
  gerarCodigoRecuperacao,
  iniciarSessao,
  limparFalhas,
  normalizarUsuario,
  registrarFalha,
  senhaConfere,
  TAMANHO_MINIMO_SENHA,
  tentativasEsgotadas,
} from '../auth.js';
import { hoje, limpar } from '../formato.js';

const rotas = Router();
const MUITAS_TENTATIVAS = 'Muitas tentativas. Aguarde 15 minutos e tente de novo.';

// O código aparece uma vez só, na resposta: não vai para o cookie nem fica guardado no navegador.
function mostrarCodigo(res, { codigo, continuar, mensagem }) {
  res.set('Cache-Control', 'no-store');
  res.render('codigo-recuperacao', { titulo: 'Código de recuperação', codigo, continuar, mensagem });
}

// ---------------------------------------------------------------- primeiro acesso

function telaPrimeiroAcesso(res, { status = 200, erro = null, dados = {} } = {}) {
  res.status(status).render('primeiro-acesso', { titulo: 'Primeiro acesso', erro, dados, tamanho: TAMANHO_MINIMO_SENHA });
}

rotas.get('/primeiro-acesso', (req, res) => {
  if (existeUsuario()) return res.redirect('/entrar');
  telaPrimeiroAcesso(res);
});

rotas.post('/primeiro-acesso', (req, res) => {
  if (existeUsuario()) return res.redirect('/entrar');
  const dados = { nome: limpar(req.body.nome), usuario: normalizarUsuario(req.body.usuario) };
  const erro =
    (!dados.nome && 'Informe seu nome.') ||
    erroNoUsuario(dados.usuario) ||
    erroNaNovaSenha(req.body.senha, req.body.confirmacao);
  if (erro) return telaPrimeiroAcesso(res, { status: 400, erro, dados });

  const registro = criarUsuario({ ...dados, senha: req.body.senha, administrador: true });
  iniciarSessao(req, registro);
  mostrarCodigo(res, {
    codigo: gerarCodigoRecuperacao(registro.id),
    continuar: '/',
    mensagem: 'Sua conta de administrador foi criada.',
  });
});

// ---------------------------------------------------------------- entrar e sair

function telaEntrar(res, { status = 200, erro = null, usuario = '' } = {}) {
  res.status(status).render('entrar', { titulo: 'Entrar', erro, usuario });
}

rotas.get('/entrar', (req, res) => {
  if (!existeUsuario()) return res.redirect('/primeiro-acesso');
  if (req.usuario) return res.redirect('/');
  telaEntrar(res);
});

rotas.post('/entrar', (req, res) => {
  const usuario = normalizarUsuario(req.body.usuario);
  if (tentativasEsgotadas(req.ip)) return telaEntrar(res, { status: 429, erro: MUITAS_TENTATIVAS, usuario });
  const registro = autenticar(usuario, req.body.senha);
  if (!registro) {
    registrarFalha(req.ip);
    return telaEntrar(res, { status: 401, erro: 'Usuário ou senha incorretos.', usuario });
  }
  limparFalhas(req.ip);
  iniciarSessao(req, registro);
  res.redirect(registro.trocar_senha ? '/trocar-senha' : '/');
});

rotas.post('/sair', (req, res) => {
  req.session = null;
  res.redirect('/entrar');
});

// ---------------------------------------------------------------- esqueci a senha

function telaRecuperar(res, { status = 200, erro = null, usuario = '' } = {}) {
  res.status(status).render('recuperar-senha', { titulo: 'Recuperar senha', erro, usuario, tamanho: TAMANHO_MINIMO_SENHA });
}

rotas.get('/recuperar-senha', (req, res) => {
  telaRecuperar(res);
});

rotas.post('/recuperar-senha', (req, res) => {
  const usuario = normalizarUsuario(req.body.usuario);
  if (tentativasEsgotadas(req.ip)) return telaRecuperar(res, { status: 429, erro: MUITAS_TENTATIVAS, usuario });
  const erroSenha = erroNaNovaSenha(req.body.senha, req.body.confirmacao);
  if (erroSenha) return telaRecuperar(res, { status: 400, erro: erroSenha, usuario });

  const registro = conferirCodigoRecuperacao(usuario, req.body.codigo);
  if (!registro) {
    registrarFalha(req.ip);
    return telaRecuperar(res, { status: 401, erro: 'Usuário ou código de recuperação incorretos.', usuario });
  }
  limparFalhas(req.ip);
  const atualizado = definirSenha(registro.id, req.body.senha);
  iniciarSessao(req, atualizado);
  mostrarCodigo(res, {
    codigo: gerarCodigoRecuperacao(registro.id),
    continuar: '/',
    mensagem: 'Senha redefinida. O código que você usou não vale mais: guarde este novo.',
  });
});

// ---------------------------------------------------------------- senha temporária

rotas.get('/trocar-senha', exigirLogin, (req, res) => {
  if (!req.usuario.trocar_senha) return res.redirect('/');
  res.render('trocar-senha', { titulo: 'Criar sua senha', erro: null, tamanho: TAMANHO_MINIMO_SENHA });
});

rotas.post('/trocar-senha', exigirLogin, (req, res) => {
  if (!req.usuario.trocar_senha) return res.redirect('/');
  const erro =
    erroNaNovaSenha(req.body.senha, req.body.confirmacao) ||
    (senhaConfere(req.usuario, req.body.senha) && 'Escolha uma senha diferente da temporária.');
  if (erro) {
    return res.status(400).render('trocar-senha', { titulo: 'Criar sua senha', erro, tamanho: TAMANHO_MINIMO_SENHA });
  }
  iniciarSessao(req, definirSenha(req.usuario.id, req.body.senha));
  mostrarCodigo(res, { codigo: gerarCodigoRecuperacao(req.usuario.id), continuar: '/', mensagem: 'Senha criada.' });
});

// ---------------------------------------------------------------- minha conta

function telaConta(req, res, { status = 200, erro = null } = {}) {
  res.status(status).render('conta', { titulo: 'Minha conta', erro, tamanho: TAMANHO_MINIMO_SENHA });
}

rotas.get('/conta', exigirLogin, exigirSenhaPropria, (req, res) => {
  telaConta(req, res);
});

rotas.post('/conta/senha', exigirLogin, exigirSenhaPropria, (req, res) => {
  const erro = senhaConfere(req.usuario, req.body.atual)
    ? erroNaNovaSenha(req.body.senha, req.body.confirmacao)
    : 'A senha atual está incorreta.';
  if (erro) return telaConta(req, res, { status: 400, erro });
  iniciarSessao(req, definirSenha(req.usuario.id, req.body.senha));
  req.session.aviso = { tipo: 'ok', texto: 'Senha alterada. Se você estava conectado em outro aparelho, entre de novo nele.' };
  res.redirect('/conta');
});

rotas.post('/conta/codigo', exigirLogin, exigirSenhaPropria, (req, res) => {
  if (!senhaConfere(req.usuario, req.body.atual)) {
    return telaConta(req, res, { status: 400, erro: 'Para gerar um novo código, confirme sua senha atual.' });
  }
  mostrarCodigo(res, {
    codigo: gerarCodigoRecuperacao(req.usuario.id),
    continuar: '/conta',
    mensagem: 'Novo código gerado. O anterior não vale mais.',
  });
});

// A cópia tem todos os dados, inclusive os acessos de todos: só administradores baixam.
rotas.get('/conta/backup', exigirLogin, exigirSenhaPropria, exigirAdministrador, async (req, res) => {
  const copia = join(tmpdir(), `nucleo-cuidar-${randomUUID()}.db`);
  await db.backup(copia);
  res.download(copia, `nucleo-cuidar-backup-${hoje()}.db`, async () => {
    await rm(copia, { force: true });
  });
});

export default rotas;
