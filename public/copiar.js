// Botões "Copiar" das telas de código de recuperação e de senha temporária.
async function copiar(botao, texto) {
  const original = botao.textContent;
  try {
    await navigator.clipboard.writeText(texto);
    botao.textContent = 'Copiado!';
  } catch {
    botao.textContent = 'Não deu para copiar: anote à mão';
  }
  setTimeout(() => { botao.textContent = original; }, 2500);
}

for (const botao of document.querySelectorAll('[data-copiar]')) {
  botao.addEventListener('click', () => copiar(botao, botao.dataset.copiar));
}

const endereco = document.querySelector('[data-endereco]');
if (endereco) endereco.textContent = location.origin;

for (const botao of document.querySelectorAll('[data-copiar-mensagem]')) {
  botao.addEventListener('click', () => {
    const { usuario, senha } = botao.dataset;
    const texto =
      `Seu acesso ao sistema do Núcleo Cuidar:\n${location.origin}\n` +
      `Usuário: ${usuario}\nSenha temporária: ${senha}\n` +
      'No primeiro acesso você vai criar a sua própria senha.';
    copiar(botao, texto);
  });
}
