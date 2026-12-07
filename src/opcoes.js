// Listas fixas usadas nos formulários. Para acrescentar uma opção, basta incluí-la aqui.

export const TIPOS_EVENTO = {
  proprio: 'Evento próprio',
  participacao: 'Participação em evento de terceiros',
  arrecadacao: 'Arrecadação em evento de terceiros',
};

export const STATUS_EVENTO = {
  planejado: 'Planejado',
  realizado: 'Realizado',
  cancelado: 'Cancelado',
};

export const CATEGORIAS_PARCEIRO = {
  patrocinador: 'Patrocinador',
  parceiro: 'Parceiro',
};

export const FORMAS_SOCIO = {
  pix: 'Pix',
  cobrador: 'Cobrador',
};

export const TIPOS_DOACAO = {
  dinheiro: 'Dinheiro',
  alimentos: 'Alimentos',
  itens: 'Itens (roupas, móveis, etc.)',
};

export const ORIGENS_DOACAO = {
  pessoa: 'Pessoa ou empresa',
  evento: 'Evento',
  correios: 'Correios',
  bazar: 'Bazar',
  nota_premiada: 'Nota Premiada Bahia',
  outro: 'Outro',
};

// Cartaz de divulgação. O tamanho de cada formato, em pixels, fica em public/cartaz.js.
export const FORMATOS_CARTAZ = {
  quadrado: 'Quadrado (WhatsApp, Instagram)',
  story: 'Vertical (status, stories)',
  a4: 'Folha A4 (imprimir)',
};

export const TEMAS_CARTAZ = {
  azul: 'Azul',
  amarelo: 'Amarelo',
  branco: 'Branco',
};

export const POSICOES_FOTO = {
  centro: 'Centro',
  topo: 'Parte de cima',
  base: 'Parte de baixo',
};
