import { app } from './app.js';
import { criarUsuario, erroNoUsuario, existeUsuario, normalizarUsuario, TAMANHO_MINIMO_SENHA } from './auth.js';

const porta = Number(process.env.PORTA || process.env.PORT) || 3000;
const senhaInicial = process.env.SENHA_INICIAL;
const usuarioInicial = normalizarUsuario(process.env.USUARIO_INICIAL || 'admin');

if (!existeUsuario()) {
  if (senhaInicial && senhaInicial.length >= TAMANHO_MINIMO_SENHA && !erroNoUsuario(usuarioInicial)) {
    criarUsuario({ nome: 'Administrador', usuario: usuarioInicial, senha: senhaInicial, administrador: true });
    console.log(`Usuário "${usuarioInicial}" criado com a SENHA_INICIAL.`);
  } else if (senhaInicial || process.env.COOKIE_SEGURO === '1') {
    // Na internet, quem abrisse primeiro a tela de primeiro acesso viraria administrador.
    console.error(
      `Defina SENHA_INICIAL com pelo menos ${TAMANHO_MINIMO_SENHA} caracteres` +
        ' (e, se quiser, USUARIO_INICIAL com 3 a 30 letras sem acento, números, ponto ou hífen).',
    );
    process.exit(1);
  }
}

app.listen(porta, () => {
  console.log(`Núcleo Cuidar rodando em http://localhost:${porta}`);
});
