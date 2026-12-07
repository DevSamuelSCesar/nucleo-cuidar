// Uso: npm run redefinir-senha -- usuario "nova senha"
// Último recurso, para quem tem acesso ao computador onde o sistema roda e ficou sem nenhum
// administrador que consiga entrar. Se o usuário não existir, ele é criado como administrador.
import { buscarPorUsuario, criarUsuario, definirSenha, erroNoUsuario, normalizarUsuario, TAMANHO_MINIMO_SENHA } from '../src/auth.js';
import { db } from '../src/banco.js';

const usuario = normalizarUsuario(process.argv[2]);
const senha = process.argv[3];

if (erroNoUsuario(usuario) || !senha || senha.length < TAMANHO_MINIMO_SENHA) {
  console.error(`Informe o usuário e a nova senha, com pelo menos ${TAMANHO_MINIMO_SENHA} caracteres:`);
  console.error('  npm run redefinir-senha -- admin "nova senha"');
  const usuarios = db.prepare('SELECT usuario, administrador, ativo FROM usuarios ORDER BY usuario').all();
  if (usuarios.length) {
    console.error('\nUsuários cadastrados:');
    for (const u of usuarios) {
      console.error(`  ${u.usuario}${u.administrador ? ' (administrador)' : ''}${u.ativo ? '' : ' (desativado)'}`);
    }
  }
  process.exit(1);
}

const existente = buscarPorUsuario(usuario);
if (existente) {
  definirSenha(existente.id, senha);
  db.prepare('UPDATE usuarios SET ativo = 1, administrador = 1 WHERE id = ?').run(existente.id);
  console.log(`Senha de "${usuario}" redefinida. Ele está ativo e é administrador.`);
} else {
  criarUsuario({ nome: usuario, usuario, senha, administrador: true });
  console.log(`Usuário "${usuario}" criado como administrador.`);
}
