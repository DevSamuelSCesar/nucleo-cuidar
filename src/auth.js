import { randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { db, gravarConfiguracao, lerConfiguracao } from './banco.js';
import { hoje } from './formato.js';

export const TAMANHO_MINIMO_SENHA = 8;

// Sem letras e números que se confundem (O e 0, I e 1), para ditar ou copiar do papel.
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function sortear(quantidade) {
  let texto = '';
  for (let i = 0; i < quantidade; i += 1) texto += ALFABETO[randomInt(ALFABETO.length)];
  return texto;
}

function gerarHash(segredo) {
  const sal = randomBytes(16).toString('hex');
  return { sal, hash: scryptSync(segredo, sal, 64).toString('hex') };
}

function confere(segredo, sal, hash) {
  if (typeof segredo !== 'string' || !sal || !hash) return false;
  return timingSafeEqual(scryptSync(segredo, sal, 64), Buffer.from(hash, 'hex'));
}

// Usado quando o usuário não existe, para a resposta demorar o mesmo tempo e não revelar quem tem cadastro.
const HASH_FALSO = gerarHash(randomBytes(16).toString('hex'));

// ---------------------------------------------------------------- validação

export function normalizarUsuario(texto) {
  return typeof texto === 'string' ? texto.trim().toLowerCase() : '';
}

export function erroNoUsuario(usuario) {
  if (!/^[a-z0-9._-]{3,30}$/.test(usuario)) {
    return 'O usuário deve ter de 3 a 30 letras sem acento, números, ponto, hífen ou sublinhado. Exemplo: maria.souza';
  }
  return null;
}

export function erroNaNovaSenha(senha, confirmacao) {
  if (typeof senha !== 'string' || senha.length < TAMANHO_MINIMO_SENHA) {
    return `A senha precisa ter pelo menos ${TAMANHO_MINIMO_SENHA} caracteres.`;
  }
  if (senha !== confirmacao) return 'As duas senhas não são iguais.';
  return null;
}

// ---------------------------------------------------------------- usuários

export function existeUsuario() {
  return db.prepare('SELECT 1 FROM usuarios LIMIT 1').get() !== undefined;
}

export function buscarUsuario(id) {
  return db.prepare('SELECT * FROM usuarios WHERE id = ?').get(id) ?? null;
}

export function buscarPorUsuario(usuario) {
  return db.prepare('SELECT * FROM usuarios WHERE usuario = ?').get(normalizarUsuario(usuario)) ?? null;
}

export function contarAdministradoresAtivos() {
  return db.prepare('SELECT COUNT(*) AS n FROM usuarios WHERE administrador = 1 AND ativo = 1').get().n;
}

export function criarUsuario({ nome, usuario, senha, administrador = false, trocarSenha = false }) {
  const { sal, hash } = gerarHash(senha);
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO usuarios (nome, usuario, senha_sal, senha_hash, administrador, trocar_senha, criado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(nome, normalizarUsuario(usuario), sal, hash, administrador ? 1 : 0, trocarSenha ? 1 : 0, hoje());
  return buscarUsuario(lastInsertRowid);
}

// Trocar a senha encerra as sessões abertas em outros aparelhos (versao_sessao muda).
export function definirSenha(id, senha, { trocarSenha = false } = {}) {
  const { sal, hash } = gerarHash(senha);
  db.prepare(
    `UPDATE usuarios SET senha_sal = ?, senha_hash = ?, trocar_senha = ?, versao_sessao = versao_sessao + 1
     WHERE id = ?`,
  ).run(sal, hash, trocarSenha ? 1 : 0, id);
  return buscarUsuario(id);
}

// Devolve o usuário se usuário e senha conferem e ele está ativo.
export function autenticar(usuario, senha) {
  const registro = buscarPorUsuario(usuario);
  if (!registro) {
    confere(String(senha ?? ''), HASH_FALSO.sal, HASH_FALSO.hash);
    return null;
  }
  return confere(senha, registro.senha_sal, registro.senha_hash) && registro.ativo ? registro : null;
}

export function senhaConfere(registro, senha) {
  return confere(senha, registro.senha_sal, registro.senha_hash);
}

export function gerarSenhaTemporaria() {
  return sortear(10).toLowerCase();
}

// ---------------------------------------------------------------- código de recuperação

export function normalizarCodigo(texto) {
  return typeof texto === 'string' ? texto.toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
}

// Gera um código novo, guarda só o hash e devolve o código para ser mostrado uma única vez.
export function gerarCodigoRecuperacao(id) {
  const codigo = sortear(12);
  const { sal, hash } = gerarHash(codigo);
  db.prepare('UPDATE usuarios SET recuperacao = ? WHERE id = ?').run(`${sal}:${hash}`, id);
  return codigo.match(/.{4}/g).join('-');
}

// Devolve o usuário se o código confere. O código vale uma vez só: quem chama gera outro.
export function conferirCodigoRecuperacao(usuario, codigo) {
  const registro = buscarPorUsuario(usuario);
  const [sal, hash] = registro?.recuperacao?.split(':') ?? [HASH_FALSO.sal, HASH_FALSO.hash];
  const certo = confere(normalizarCodigo(codigo), sal, hash);
  return certo && registro?.ativo ? registro : null;
}

// ---------------------------------------------------------------- tentativas de login

// Falhas de login e de recuperação por endereço. Ficam na memória: reiniciar o sistema zera a contagem.
const MAXIMO_FALHAS = 10;
const JANELA_FALHAS_MS = 15 * 60 * 1000;
const falhas = new Map();

export function tentativasEsgotadas(endereco) {
  const registro = falhas.get(endereco);
  if (!registro) return false;
  if (Date.now() - registro.inicio > JANELA_FALHAS_MS) {
    falhas.delete(endereco);
    return false;
  }
  return registro.quantidade >= MAXIMO_FALHAS;
}

export function registrarFalha(endereco) {
  const registro = falhas.get(endereco);
  if (registro && Date.now() - registro.inicio <= JANELA_FALHAS_MS) registro.quantidade += 1;
  else falhas.set(endereco, { inicio: Date.now(), quantidade: 1 });
}

export function limparFalhas(endereco) {
  falhas.delete(endereco);
}

// ---------------------------------------------------------------- sessão

export function segredoDaSessao() {
  let segredo = lerConfiguracao('segredo_sessao');
  if (!segredo) {
    segredo = randomBytes(32).toString('hex');
    gravarConfiguracao('segredo_sessao', segredo);
  }
  return segredo;
}

export function iniciarSessao(req, registro) {
  req.session.usuario = registro.id;
  req.session.versao = registro.versao_sessao;
}

// Carrega quem está logado em cada pedido. Usuário desativado ou com senha trocada em outro
// aparelho perde a sessão aqui.
export function carregarUsuario(req, res, next) {
  const registro = req.session.usuario ? buscarUsuario(req.session.usuario) : null;
  if (registro && registro.ativo && registro.versao_sessao === req.session.versao) {
    req.usuario = registro;
  } else {
    delete req.session.usuario;
    delete req.session.versao;
    req.usuario = null;
  }
  next();
}

export function exigirLogin(req, res, next) {
  if (req.usuario) return next();
  res.redirect('/entrar');
}

// Quem entrou com senha temporária precisa criar a própria antes de usar o sistema.
export function exigirSenhaPropria(req, res, next) {
  if (req.usuario?.trocar_senha) return res.redirect('/trocar-senha');
  next();
}

export function exigirAdministrador(req, res, next) {
  if (req.usuario?.administrador) return next();
  res.status(403).render('erro', {
    titulo: 'Acesso restrito',
    mensagem: 'Só administradores podem abrir esta página.',
  });
}
