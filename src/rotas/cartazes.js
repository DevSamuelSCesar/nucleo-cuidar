// Cartaz de divulgação de um evento. O desenho é feito no navegador (public/cartaz.js); aqui só
// ficam os textos padrão e o que a pessoa salvou.
import express, { Router } from 'express';
import { db } from '../banco.js';
import { buscarEvento } from '../consultas.js';
import { dataPorExtenso, hoje, moeda } from '../formato.js';
import { FORMATOS_CARTAZ, POSICOES_FOTO, TEMAS_CARTAZ } from '../opcoes.js';

// Campos de texto e o tamanho máximo de cada um.
export const CAMPOS_TEXTO = {
  chamada: 50,
  titulo: 90,
  subtitulo: 120,
  data: 60,
  horario: 40,
  local: 100,
  preco_rotulo: 20,
  preco: 24,
  informacoes: 220,
  contato: 80,
};

// A foto vem reduzida pelo navegador (cerca de 200 KB); o limite deixa folga para fotos de celular.
const TAMANHO_MAXIMO_FOTO = 4 * 1024 * 1024;
const FOTO_VALIDA = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

export const lerCorpoDoCartaz = express.urlencoded({ extended: false, limit: '6mb' });

const CHAMADAS = {
  proprio: 'Evento beneficente',
  participacao: 'O Núcleo Cuidar estará lá',
  arrecadacao: 'Arrecadação solidária',
};

const INFORMACOES = {
  proprio: 'Toda a renda é revertida para o Núcleo Cuidar.',
  participacao: 'Venha prestigiar e ajudar o Núcleo Cuidar.',
  arrecadacao: 'Leve 1 kg de alimento não perecível e ajude o Núcleo Cuidar.',
};

export function cartazPadrao(evento) {
  return {
    formato: 'quadrado',
    tema: 'azul',
    chamada: CHAMADAS[evento.tipo] ?? '',
    titulo: evento.nome,
    subtitulo: '',
    data: dataPorExtenso(evento.data) || 'Data a definir',
    horario: '',
    local: evento.local ?? '',
    preco_rotulo: 'Ingresso',
    preco: evento.valor_ingresso_centavos ? moeda(evento.valor_ingresso_centavos) : '',
    informacoes: INFORMACOES[evento.tipo] ?? '',
    contato: '',
    foto: '',
    foto_posicao: 'centro',
  };
}

function lerCartaz(corpo) {
  const dados = {
    formato: Object.hasOwn(FORMATOS_CARTAZ, corpo.formato ?? '') ? corpo.formato : 'quadrado',
    tema: Object.hasOwn(TEMAS_CARTAZ, corpo.tema ?? '') ? corpo.tema : 'azul',
    foto_posicao: Object.hasOwn(POSICOES_FOTO, corpo.foto_posicao ?? '') ? corpo.foto_posicao : 'centro',
  };
  for (const [campo, maximo] of Object.entries(CAMPOS_TEXTO)) {
    const texto = typeof corpo[campo] === 'string' ? corpo[campo].replace(/\r\n?/g, '\n').trim() : '';
    dados[campo] = texto.slice(0, maximo);
  }
  const foto = typeof corpo.foto === 'string' ? corpo.foto : '';
  const fotoOk = foto === '' || (foto.length <= TAMANHO_MAXIMO_FOTO && FOTO_VALIDA.test(foto));
  dados.foto = fotoOk ? foto : '';
  return { dados, fotoRecusada: !fotoOk };
}

function cartazSalvo(eventoId) {
  const linha = db.prepare('SELECT dados FROM cartazes WHERE evento_id = ?').get(eventoId);
  return linha ? JSON.parse(linha.dados) : null;
}

const rotas = Router();

rotas.get('/:id/cartaz', (req, res, next) => {
  const evento = buscarEvento(req.params.id);
  if (!evento) return next();
  const padrao = cartazPadrao(evento);
  const salvo = cartazSalvo(evento.id);
  res.render('eventos/cartaz', {
    titulo: `Cartaz: ${evento.nome}`,
    evento,
    padrao,
    cartaz: { ...padrao, ...salvo },
    salvo: Boolean(salvo),
    campos: CAMPOS_TEXTO,
  });
});

rotas.post('/:id/cartaz', (req, res, next) => {
  const evento = buscarEvento(req.params.id);
  if (!evento) return next();
  const { dados, fotoRecusada } = lerCartaz(req.body);
  db.prepare(
    `INSERT INTO cartazes (evento_id, dados, atualizado_em) VALUES (?, ?, ?)
     ON CONFLICT (evento_id) DO UPDATE SET dados = excluded.dados, atualizado_em = excluded.atualizado_em`,
  ).run(evento.id, JSON.stringify(dados), hoje());
  req.session.aviso = fotoRecusada
    ? { tipo: 'erro', texto: 'Textos salvos, mas a foto não foi aceita. Use uma imagem JPG ou PNG.' }
    : { tipo: 'ok', texto: 'Cartaz salvo.' };
  res.redirect(`/eventos/${evento.id}/cartaz`);
});

export default rotas;
