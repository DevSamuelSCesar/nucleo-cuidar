import { Router } from 'express';
import { db } from '../banco.js';
import {
  buscarPorUsuario,
  buscarUsuario,
  contarAdministradoresAtivos,
  criarUsuario,
  definirSenha,
  erroNoUsuario,
  exigirAdministrador,
  gerarSenhaTemporaria,
  normalizarUsuario,
} from '../auth.js';
import { limpar } from '../formato.js';

const rotas = Router();
rotas.use(exigirAdministrador);

function mostrarSenhaTemporaria(res, registro, mensagem) {
  const senha = gerarSenhaTemporaria();
  definirSenha(registro.id, senha, { trocarSenha: true });
  res.set('Cache-Control', 'no-store');
  res.render('usuarios/senha-temporaria', { titulo: 'Senha temporária', registro, senha, mensagem });
}

function lerFormulario(corpo, existente, req) {
  const dados = {
    nome: limpar(corpo.nome),
    usuario: normalizarUsuario(corpo.usuario),
    administrador: corpo.administrador === '1' ? 1 : 0,
    ativo: existente ? (corpo.ativo === '1' ? 1 : 0) : 1,
  };
  // Ninguém muda o próprio perfil nem se desativa: evita ficar sem acesso por engano.
  if (existente?.id === req.usuario.id) {
    dados.administrador = existente.administrador;
    dados.ativo = existente.ativo;
  }
  const erros = [];
  if (!dados.nome) erros.push('Informe o nome.');
  const erroUsuario = erroNoUsuario(dados.usuario);
  if (erroUsuario) erros.push(erroUsuario);
  const outro = buscarPorUsuario(dados.usuario);
  if (!erroUsuario && outro && outro.id !== existente?.id) erros.push('Já existe alguém com esse usuário.');
  const deixaDeSerAdministrador = existente?.administrador && existente.ativo && (!dados.administrador || !dados.ativo);
  if (deixaDeSerAdministrador && contarAdministradoresAtivos() <= 1) {
    erros.push('Este é o único administrador ativo. Torne outra pessoa administradora antes.');
  }
  return { dados, erros };
}

function telaFormulario(res, { status = 200, titulo, registro, acao, erros = [], req }) {
  res.status(status).render('usuarios/formulario', {
    titulo,
    registro,
    acao,
    erros,
    proprio: registro.id === req.usuario.id,
  });
}

rotas.get('/', (req, res) => {
  const usuarios = db
    .prepare('SELECT * FROM usuarios ORDER BY ativo DESC, nome COLLATE NOCASE')
    .all();
  res.render('usuarios/lista', { titulo: 'Usuários', usuarios });
});

rotas.get('/novo', (req, res) => {
  telaFormulario(res, { titulo: 'Novo usuário', registro: { administrador: 0, ativo: 1 }, acao: '/usuarios', req });
});

rotas.post('/', (req, res) => {
  const { dados, erros } = lerFormulario(req.body, null, req);
  if (erros.length) {
    return telaFormulario(res, { status: 400, titulo: 'Novo usuário', registro: dados, acao: '/usuarios', erros, req });
  }
  // A senha de verdade é trocada logo abaixo pela temporária, que a pessoa troca no primeiro acesso.
  const registro = criarUsuario({ ...dados, senha: gerarSenhaTemporaria(), trocarSenha: true });
  mostrarSenhaTemporaria(res, registro, `${registro.nome} foi cadastrado(a).`);
});

rotas.get('/:id/editar', (req, res, next) => {
  const registro = buscarUsuario(req.params.id);
  if (!registro) return next();
  telaFormulario(res, { titulo: 'Editar usuário', registro, acao: `/usuarios/${registro.id}`, req });
});

rotas.post('/:id', (req, res, next) => {
  const existente = buscarUsuario(req.params.id);
  if (!existente) return next();
  const { dados, erros } = lerFormulario(req.body, existente, req);
  if (erros.length) {
    return telaFormulario(res, {
      status: 400,
      titulo: 'Editar usuário',
      registro: { ...dados, id: existente.id },
      acao: `/usuarios/${existente.id}`,
      erros,
      req,
    });
  }
  db.prepare('UPDATE usuarios SET nome = ?, usuario = ?, administrador = ?, ativo = ? WHERE id = ?')
    .run(dados.nome, dados.usuario, dados.administrador, dados.ativo, existente.id);
  req.session.aviso = { tipo: 'ok', texto: 'Usuário atualizado.' };
  res.redirect('/usuarios');
});

rotas.post('/:id/redefinir-senha', (req, res, next) => {
  const registro = buscarUsuario(req.params.id);
  if (!registro) return next();
  if (registro.id === req.usuario.id) {
    req.session.aviso = { tipo: 'erro', texto: 'Para trocar a sua própria senha, use Minha conta.' };
    return res.redirect('/usuarios');
  }
  mostrarSenhaTemporaria(res, registro, `A senha de ${registro.nome} foi redefinida.`);
});

export default rotas;
