// Editor do cartaz de divulgação. Desenha o cartaz num <canvas> a partir do formulário ao lado,
// a cada tecla, e baixa o resultado como PNG. Nada sai do navegador além do "Salvar alterações".
//
// O padrão visual (logo, cores, faixa nas três cores do logo e rodapé com o slogan) fica fixo aqui.
// A disposição se adapta sozinha: os textos encolhem ou crescem para caber em cada formato.
(() => {
  const script = document.currentScript;
  const form = document.getElementById('form-cartaz');
  const canvas = document.getElementById('cartaz');
  const ctx = canvas.getContext('2d');
  const campoFoto = form.elements.foto;
  const arquivoFoto = document.getElementById('arquivo-foto');
  const botaoRemoverFoto = document.getElementById('remover-foto');
  const estado = document.getElementById('estado-cartaz');
  const avisoFoto = document.getElementById('aviso-foto');

  const FORMATOS = { quadrado: [1080, 1080], story: [1080, 1920], a4: [1240, 1754] };

  // Cores do logo: azul #3C3C98, amarelo #FCF018, vermelho #F03030.
  const TEMAS = {
    azul: {
      fundo: '#3C3C98', fundo2: '#2C2C7A', bolhas: 'rgba(255, 255, 255, 0.07)',
      texto: '#FFFFFF', suave: '#DCDCF7', rotulo: '#FCF018',
      chamada: '#FCF018', textoChamada: '#2C2C7A', barra: '#FCF018',
      selo: '#FCF018', textoSelo: '#2C2C7A', contato: '#FCF018',
      moldura: '#FFFFFF', rodape: '#FFFFFF', textoRodape: '#3C3C98', suaveRodape: '#5B5B77',
    },
    amarelo: {
      fundo: '#FCF018', fundo2: '#F2DF00', bolhas: 'rgba(60, 60, 152, 0.08)',
      texto: '#2C2C7A', suave: '#3C3C98', rotulo: '#C4201F',
      chamada: '#3C3C98', textoChamada: '#FFFFFF', barra: '#F03030',
      selo: '#F03030', textoSelo: '#FFFFFF', contato: '#2C2C7A',
      moldura: '#3C3C98', rodape: '#3C3C98', textoRodape: '#FFFFFF', suaveRodape: '#DCDCF7',
    },
    branco: {
      fundo: '#FFFFFF', fundo2: '#EEEEF9', bolhas: 'rgba(60, 60, 152, 0.06)',
      texto: '#2C2C7A', suave: '#4A4A6A', rotulo: '#C4201F',
      chamada: '#F03030', textoChamada: '#FFFFFF', barra: '#FCF018',
      selo: '#3C3C98', textoSelo: '#FCF018', contato: '#C4201F',
      moldura: '#3C3C98', rodape: '#3C3C98', textoRodape: '#FFFFFF', suaveRodape: '#DCDCF7',
    },
  };

  const FONTE = '"Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  const PROPORCAO_LOGO = 544 / 275;

  const logo = new Image();
  logo.src = '/logo.png';
  logo.addEventListener('load', () => desenhar());

  let foto = null;
  let regioes = [];
  let alterado = false;

  // ------------------------------------------------------------ texto

  function fonte(peso, tamanho) {
    return `${peso} ${Math.round(tamanho)}px ${FONTE}`;
  }

  // Quebra só em espaço comum: o espaço especial de "R$ 60,00" mantém o valor junto.
  function quebrar(texto, largura) {
    const linhas = [];
    for (const paragrafo of texto.split('\n')) {
      let linha = '';
      for (const palavra of paragrafo.split(/[ \t]+/).filter(Boolean)) {
        const tentativa = linha ? `${linha} ${palavra}` : palavra;
        if (!linha || ctx.measureText(tentativa).width <= largura) linha = tentativa;
        else {
          linhas.push(linha);
          linha = palavra;
        }
      }
      if (linha) linhas.push(linha);
    }
    return linhas;
  }

  // Procura o maior tamanho de letra em que o texto cabe na largura e no número de linhas.
  function ajustar(texto, { largura, maximo, minimo, linhas: maxLinhas, peso, entrelinha = 1.15 }) {
    let tamanho = maximo;
    let linhas = [];
    while (true) {
      ctx.font = fonte(peso, tamanho);
      linhas = quebrar(texto, largura);
      const cabe = linhas.length <= maxLinhas && linhas.every((l) => ctx.measureText(l).width <= largura);
      if (cabe || tamanho <= minimo) break;
      tamanho = Math.max(minimo, tamanho * 0.94);
    }
    if (linhas.length > maxLinhas) {
      linhas = linhas.slice(0, maxLinhas);
      linhas[maxLinhas - 1] += '…';
    }
    return { tamanho, linhas, peso, entrelinha, altura: linhas.length * tamanho * entrelinha };
  }

  function escreverLinhas(bloco, x, y, cor, largura, alinhamento = 'left') {
    ctx.font = fonte(bloco.peso, bloco.tamanho);
    ctx.fillStyle = cor;
    ctx.textAlign = alinhamento;
    ctx.textBaseline = 'top';
    bloco.linhas.forEach((linha, i) => {
      // O último argumento comprime a linha se uma palavra sozinha for mais larga que o espaço.
      ctx.fillText(linha, x, y + i * bloco.tamanho * bloco.entrelinha, largura);
    });
  }

  // ------------------------------------------------------------ formas

  function retangulo(x, y, w, h, r) {
    const raio = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + raio, y);
    ctx.arcTo(x + w, y, x + w, y + h, raio);
    ctx.arcTo(x + w, y + h, x, y + h, raio);
    ctx.arcTo(x, y + h, x, y, raio);
    ctx.arcTo(x, y, x + w, y, raio);
    ctx.closePath();
  }

  function circulo(x, y, r, cor) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = cor;
    ctx.fill();
  }

  // Quadrado amarelo inclinado com o círculo vermelho: o desenho do logo, sem o texto.
  function marca(cx, cy, lado, corQuadrado) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((-14 * Math.PI) / 180);
    retangulo(-lado / 2, -lado / 2, lado, lado, lado * 0.08);
    ctx.fillStyle = corQuadrado;
    ctx.fill();
    ctx.restore();
    circulo(cx - lado * 0.04, cy - lado * 0.04, lado * 0.25, '#F03030');
    circulo(cx - lado * 0.1, cy - lado * 0.12, lado * 0.065, '#FFFFFF');
  }

  // ------------------------------------------------------------ disposição

  // Mede todos os blocos numa escala "s". Devolve os blocos e a altura que ocupam.
  function medir(d, s, u, largura, comFoto) {
    const blocos = [];
    const gap = 36 * u * s;

    if (d.chamada) {
      ctx.font = fonte(800, 32 * u * s);
      const texto = d.chamada.toUpperCase();
      const tamanho = 32 * u * s;
      const w = Math.min(largura, ctx.measureText(texto).width + tamanho * 1.6);
      blocos.push({ tipo: 'chamada', campo: 'chamada', texto, tamanho, w, altura: tamanho * 1.9, gapDepois: 22 * u * s });
    }
    if (d.titulo) {
      const t = ajustar(d.titulo, { largura, maximo: 128 * u * s, minimo: 62 * u * s, linhas: 3, peso: 900, entrelinha: 1.04 });
      blocos.push({ tipo: 'texto', campo: 'titulo', cor: 'texto', ...t });
    }
    if (d.subtitulo) {
      const t = ajustar(d.subtitulo, { largura, maximo: 46 * u * s, minimo: 32 * u * s, linhas: 2, peso: 600, entrelinha: 1.2 });
      blocos.push({ tipo: 'texto', campo: 'subtitulo', cor: 'suave', ...t });
    }
    if (comFoto) blocos.push({ tipo: 'foto', campo: 'foto', altura: 0 });

    const linhasInfo = [
      ['Data', d.data, 'data'],
      ['Horário', d.horario, 'horario'],
      ['Local', d.local, 'local'],
    ].filter(([, valor]) => valor);
    if (linhasInfo.length || d.preco) {
      const lado = d.preco ? 230 * u * s : 0;
      const larguraInfo = largura - (lado ? lado + 50 * u : 0) - 34 * u;
      const linhas = linhasInfo.map(([rotulo, valor, campo]) => {
        const v = ajustar(valor, { largura: larguraInfo, maximo: 44 * u * s, minimo: 30 * u * s, linhas: 2, peso: 800, entrelinha: 1.12 });
        const tamanhoRotulo = 23 * u * s;
        return { rotulo: rotulo.toUpperCase(), tamanhoRotulo, valor: v, campo, altura: tamanhoRotulo * 1.35 + v.altura };
      });
      const espaco = 22 * u * s;
      const alturaLinhas = linhas.reduce((t, l) => t + l.altura, 0) + espaco * Math.max(0, linhas.length - 1);
      blocos.push({
        tipo: 'info', linhas, espaco, lado, larguraInfo,
        altura: Math.max(alturaLinhas, lado ? lado * 1.12 : 0),
        alturaLinhas,
      });
    }
    if (d.informacoes) {
      const t = ajustar(d.informacoes, { largura, maximo: 34 * u * s, minimo: 25 * u * s, linhas: 4, peso: 500, entrelinha: 1.3 });
      blocos.push({ tipo: 'texto', campo: 'informacoes', cor: 'texto', ...t });
    }
    if (d.contato) {
      const t = ajustar(d.contato, { largura, maximo: 36 * u * s, minimo: 25 * u * s, linhas: 2, peso: 800, entrelinha: 1.2 });
      blocos.push({ tipo: 'texto', campo: 'contato', cor: 'contato', ...t });
    }

    let altura = 0;
    blocos.forEach((b, i) => {
      b.gapDepois ??= gap;
      altura += b.altura + (i < blocos.length - 1 ? b.gapDepois : 0);
    });
    return { blocos, altura, gap };
  }

  // Escolhe a maior escala em que tudo cabe. Com foto, os textos não crescem além do normal e
  // a foto fica com pelo menos um terço da altura livre.
  function dispor(d, u, largura, disponivel, comFoto) {
    const fotoMinima = comFoto ? Math.max(240 * u, disponivel * 0.36) : 0;
    let menor = 0.55;
    let maior = comFoto ? 1 : 1.45;
    let melhor = medir(d, menor, u, largura, comFoto);
    for (let i = 0; i < 12; i += 1) {
      const s = (menor + maior) / 2;
      const medida = medir(d, s, u, largura, comFoto);
      if (medida.altura + fotoMinima <= disponivel) {
        melhor = medida;
        menor = s;
      } else {
        maior = s;
      }
    }
    if (melhor.altura + fotoMinima > disponivel) melhor = medir(d, 0.55, u, largura, comFoto);
    return melhor;
  }

  // ------------------------------------------------------------ desenho

  function valores() {
    const d = Object.fromEntries(new FormData(form));
    for (const chave of Object.keys(d)) if (typeof d[chave] === 'string') d[chave] = d[chave].trim();
    return d;
  }

  function desenhar() {
    const d = valores();
    const tema = TEMAS[d.tema] ?? TEMAS.azul;
    const [W, H] = FORMATOS[d.formato] ?? FORMATOS.quadrado;
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    const u = W / 1080;
    const m = 72 * u;
    const largura = W - 2 * m;
    regioes = [];

    // Fundo
    const gradiente = ctx.createLinearGradient(0, 0, 0, H);
    gradiente.addColorStop(0, tema.fundo);
    gradiente.addColorStop(1, tema.fundo2);
    ctx.fillStyle = gradiente;
    ctx.fillRect(0, 0, W, H);
    circulo(W * 0.96, H * 0.1, W * 0.34, tema.bolhas);
    circulo(W * 0.02, H * 0.74, W * 0.24, tema.bolhas);

    // Logo, sempre sobre branco: ele tem fundo transparente e o amarelo some no tema amarelo.
    const alturaLogo = 116 * u;
    const larguraLogo = alturaLogo * PROPORCAO_LOGO;
    const folga = 18 * u;
    const topoLogo = m * 0.75;
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.14)';
    ctx.shadowBlur = 24 * u;
    ctx.shadowOffsetY = 6 * u;
    retangulo(m, topoLogo, larguraLogo + 2 * folga, alturaLogo + 2 * folga, 26 * u);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.restore();
    if (logo.complete && logo.naturalWidth) ctx.drawImage(logo, m + folga, topoLogo + folga, larguraLogo, alturaLogo);

    // Rodapé fixo: faixa nas três cores do logo, slogan e instituição.
    const alturaRodape = 150 * u;
    const alturaFaixa = 14 * u;
    const topoRodape = H - alturaRodape;
    ['#3C3C98', '#FCF018', '#F03030'].forEach((cor, i) => {
      ctx.fillStyle = cor;
      ctx.fillRect((W / 3) * i, topoRodape - alturaFaixa, W / 3 + 1, alturaFaixa);
    });
    ctx.fillStyle = tema.rodape;
    ctx.fillRect(0, topoRodape, W, alturaRodape);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = tema.textoRodape;
    ctx.font = fonte(900, 50 * u);
    ctx.fillText('Quem ama cuida!', m, topoRodape + 72 * u);
    ctx.fillStyle = tema.suaveRodape;
    ctx.font = fonte(600, 26 * u);
    ctx.fillText('Núcleo Cuidar · APOSDEN · Itabuna-BA', m, topoRodape + 114 * u, W - 2 * m - 130 * u);
    marca(W - m - 46 * u, topoRodape + alturaRodape / 2, 92 * u, '#FCF018');

    // Corpo
    const topo = topoLogo + alturaLogo + 2 * folga + 54 * u;
    const base = topoRodape - alturaFaixa - 54 * u;
    const disponivel = base - topo;
    let { blocos, altura } = dispor(d, u, largura, disponivel, Boolean(foto));
    // Se o texto é tanto que a foto ficaria uma tira, ela sai do cartaz e a página avisa.
    const fotoNaoCabe = foto && disponivel - altura < 150 * u;
    avisoFoto.hidden = !fotoNaoCabe;
    if (fotoNaoCabe) ({ blocos, altura } = dispor(d, u, largura, disponivel, false));
    let sobra = Math.max(0, disponivel - altura);
    let y = topo;

    const blocoFoto = blocos.find((b) => b.tipo === 'foto');
    if (blocoFoto) {
      blocoFoto.altura = sobra;
      sobra = 0;
    } else if (blocos.length > 1) {
      // Sem foto, o espaço que sobra vai um pouco para os intervalos e o resto centraliza o conjunto.
      const extra = Math.min(sobra / (blocos.length - 1), 46 * u);
      blocos.slice(0, -1).forEach((b) => { b.gapDepois += extra; });
      sobra -= extra * (blocos.length - 1);
      y += sobra / 2;
    } else {
      y += sobra / 2;
    }

    for (const bloco of blocos) {
      desenharBloco(bloco, d, tema, { x: m, y, largura, u });
      y += bloco.altura + bloco.gapDepois;
    }
  }

  function desenharBloco(bloco, d, tema, { x, y, largura, u }) {
    if (bloco.tipo === 'chamada') {
      retangulo(x, y, bloco.w, bloco.altura, bloco.altura / 2);
      ctx.fillStyle = tema.chamada;
      ctx.fill();
      ctx.font = fonte(800, bloco.tamanho);
      ctx.fillStyle = tema.textoChamada;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(bloco.texto, x + bloco.w / 2, y + bloco.altura / 2 + bloco.tamanho * 0.04, bloco.w - bloco.tamanho);
      regioes.push({ campo: 'chamada', x, y, w: bloco.w, h: bloco.altura });
    }

    if (bloco.tipo === 'texto') {
      escreverLinhas(bloco, x, y, tema[bloco.cor], largura);
      regioes.push({ campo: bloco.campo, x, y, w: largura, h: bloco.altura });
    }

    if (bloco.tipo === 'foto' && bloco.altura > 0) {
      const borda = 8 * u;
      ctx.save();
      retangulo(x, y, largura, bloco.altura, 30 * u);
      ctx.fillStyle = tema.moldura;
      ctx.fill();
      retangulo(x + borda, y + borda, largura - 2 * borda, bloco.altura - 2 * borda, 24 * u);
      ctx.clip();
      desenharFotoCobrindo(x + borda, y + borda, largura - 2 * borda, bloco.altura - 2 * borda, d.foto_posicao);
      ctx.restore();
      regioes.push({ campo: 'foto', x, y, w: largura, h: bloco.altura });
    }

    if (bloco.tipo === 'info') {
      const recuo = 34 * u;
      let yLinha = y + (bloco.altura - bloco.alturaLinhas) / 2;
      if (bloco.linhas.length) {
        retangulo(x, yLinha, 9 * u, bloco.alturaLinhas, 5 * u);
        ctx.fillStyle = tema.barra;
        ctx.fill();
      }
      for (const linha of bloco.linhas) {
        ctx.font = fonte(800, linha.tamanhoRotulo);
        ctx.fillStyle = tema.rotulo;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(linha.rotulo, x + recuo, yLinha, bloco.larguraInfo);
        escreverLinhas(linha.valor, x + recuo, yLinha + linha.tamanhoRotulo * 1.35, tema.texto, bloco.larguraInfo);
        regioes.push({ campo: linha.campo, x, y: yLinha, w: bloco.larguraInfo + recuo, h: linha.altura });
        yLinha += linha.altura + bloco.espaco;
      }
      if (bloco.lado) desenharSelo(d, tema, x + largura - bloco.lado / 2 - 6 * u, y + bloco.altura / 2, bloco.lado, u);
    }
  }

  // Valor do ingresso num quadrado inclinado, como o quadrado do logo.
  function desenharSelo(d, tema, cx, cy, lado, u) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((-7 * Math.PI) / 180);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.18)';
    ctx.shadowBlur = 22 * u;
    ctx.shadowOffsetY = 8 * u;
    retangulo(-lado / 2, -lado / 2, lado, lado, lado * 0.09);
    ctx.fillStyle = tema.selo;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = tema.textoSelo;
    ctx.textAlign = 'center';
    const util = lado * 0.84;
    const rotulo = (d.preco_rotulo || '').toUpperCase();
    const valor = ajustar(d.preco, { largura: util, maximo: lado * 0.25, minimo: lado * 0.12, linhas: 2, peso: 900, entrelinha: 1.02 });
    const tamanhoRotulo = lado * 0.105;
    const alturaTotal = (rotulo ? tamanhoRotulo * 1.4 : 0) + valor.altura;
    let yTexto = -alturaTotal / 2;
    if (rotulo) {
      ctx.font = fonte(800, tamanhoRotulo);
      ctx.textBaseline = 'top';
      ctx.fillText(rotulo, 0, yTexto, util);
      yTexto += tamanhoRotulo * 1.4;
    }
    escreverLinhas(valor, 0, yTexto, tema.textoSelo, util, 'center');
    ctx.restore();
    regioes.push({ campo: 'preco', x: cx - lado / 2, y: cy - lado / 2, w: lado, h: lado });
  }

  function desenharFotoCobrindo(x, y, w, h, posicao) {
    const escala = Math.max(w / foto.naturalWidth, h / foto.naturalHeight);
    const fw = foto.naturalWidth * escala;
    const fh = foto.naturalHeight * escala;
    const fracaoVertical = { topo: 0, centro: 0.5, base: 1 }[posicao] ?? 0.5;
    ctx.drawImage(foto, x + (w - fw) / 2, y + (h - fh) * fracaoVertical, fw, fh);
  }

  // ------------------------------------------------------------ foto

  function usarFoto(endereco) {
    if (!endereco) {
      foto = null;
      botaoRemoverFoto.hidden = true;
      desenhar();
      return;
    }
    const imagem = new Image();
    imagem.addEventListener('load', () => {
      foto = imagem;
      botaoRemoverFoto.hidden = false;
      desenhar();
    });
    imagem.src = endereco;
  }

  // Reduz a foto antes de guardar: foto de celular tem vários MB e o cartaz não precisa disso.
  function reduzir(arquivo) {
    return new Promise((resolver, rejeitar) => {
      const endereco = URL.createObjectURL(arquivo);
      const imagem = new Image();
      imagem.addEventListener('load', () => {
        const maior = 1600;
        const escala = Math.min(1, maior / Math.max(imagem.naturalWidth, imagem.naturalHeight));
        const temporario = document.createElement('canvas');
        temporario.width = Math.round(imagem.naturalWidth * escala);
        temporario.height = Math.round(imagem.naturalHeight * escala);
        temporario.getContext('2d').drawImage(imagem, 0, 0, temporario.width, temporario.height);
        URL.revokeObjectURL(endereco);
        resolver(temporario.toDataURL('image/jpeg', 0.85));
      });
      imagem.addEventListener('error', () => {
        URL.revokeObjectURL(endereco);
        rejeitar(new Error('imagem inválida'));
      });
      imagem.src = endereco;
    });
  }

  arquivoFoto.addEventListener('change', async () => {
    const arquivo = arquivoFoto.files[0];
    if (!arquivo) return;
    try {
      campoFoto.value = await reduzir(arquivo);
      marcarAlterado();
      usarFoto(campoFoto.value);
    } catch {
      alert('Não foi possível abrir esta imagem. Tente uma foto em JPG ou PNG.');
    }
    arquivoFoto.value = '';
  });

  botaoRemoverFoto.addEventListener('click', () => {
    campoFoto.value = '';
    marcarAlterado();
    usarFoto('');
  });

  // ------------------------------------------------------------ edição

  function marcarAlterado() {
    alterado = true;
    estado.textContent = 'Há alterações não salvas.';
  }

  form.addEventListener('input', (evento) => {
    if (evento.target === arquivoFoto) return;
    marcarAlterado();
    desenhar();
  });
  form.addEventListener('change', (evento) => {
    if (evento.target === arquivoFoto) return;
    desenhar();
  });
  form.addEventListener('submit', () => {
    alterado = false;
  });
  window.addEventListener('beforeunload', (evento) => {
    if (alterado) evento.preventDefault();
  });

  document.getElementById('restaurar').addEventListener('click', () => {
    if (!confirm('Voltar todos os campos para o padrão do evento? A foto também é removida.')) return;
    for (const campo of form.querySelectorAll('[data-padrao]')) {
      if (campo.type === 'radio') campo.checked = campo.value === campo.dataset.padrao;
      else campo.value = campo.dataset.padrao;
    }
    marcarAlterado();
    usarFoto('');
  });

  function posicaoNoCartaz(evento) {
    const caixa = canvas.getBoundingClientRect();
    return {
      x: ((evento.clientX - caixa.left) / caixa.width) * canvas.width,
      y: ((evento.clientY - caixa.top) / caixa.height) * canvas.height,
    };
  }

  function regiaoEm(evento) {
    const { x, y } = posicaoNoCartaz(evento);
    // A última desenhada fica por cima (o selo do valor sobre as linhas de informação).
    return [...regioes].reverse().find((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
  }

  canvas.addEventListener('click', (evento) => {
    const regiao = regiaoEm(evento);
    if (!regiao) return;
    if (regiao.campo === 'foto') return arquivoFoto.click();
    const campo = form.elements[regiao.campo];
    campo.scrollIntoView({ behavior: 'smooth', block: 'center' });
    campo.focus({ preventScroll: true });
    campo.select?.();
    campo.classList.remove('campo-piscando');
    void campo.offsetWidth;
    campo.classList.add('campo-piscando');
  });

  canvas.addEventListener('mousemove', (evento) => {
    canvas.style.cursor = regiaoEm(evento) ? 'pointer' : 'default';
  });

  // ------------------------------------------------------------ baixar e compartilhar

  const nomeArquivo = `${script.dataset.arquivo || 'cartaz'}.png`;

  function gerarArquivo() {
    return new Promise((resolver) => canvas.toBlob(resolver, 'image/png'));
  }

  document.getElementById('baixar').addEventListener('click', async () => {
    const blob = await gerarArquivo();
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = nomeArquivo;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  });

  const botaoCompartilhar = document.getElementById('compartilhar');
  const teste = new File([''], nomeArquivo, { type: 'image/png' });
  if (navigator.canShare?.({ files: [teste] })) {
    botaoCompartilhar.hidden = false;
    botaoCompartilhar.addEventListener('click', async () => {
      const arquivo = new File([await gerarArquivo()], nomeArquivo, { type: 'image/png' });
      try {
        await navigator.share({ files: [arquivo], title: form.elements.titulo.value });
      } catch {
        // A pessoa fechou a janela de compartilhar.
      }
    });
  }

  usarFoto(campoFoto.value);
  desenhar();
})();
