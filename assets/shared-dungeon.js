/* Regras compartilhadas da Dungeon Co. (rateio e categorias do caixa) */
(function () {
  const { sum, ym } = Dash;
  const CATEGORIAS = {
    Entrada: ['Venda direta', 'Encomenda', 'Marketplace', 'Aporte', 'Outros'],
    'Saída': ['Insumos', 'Equipamentos', 'Manutenção', 'Marketing', 'Frete', 'Taxas', 'Repasse', 'Outros']
  };
  const DEF = { rateio: { insumos: 30, equipamentos: 20, caixa: 15, lucro: 35 }, cotaJulia: 50 };

  function withDefaults(st) {
    st = st || {};
    return Object.assign({}, DEF, st, { rateio: Object.assign({}, DEF.rateio, st.rateio || {}) });
  }

  /** Resultado de um período: rows já filtradas. */
  function resultado(rows, st) {
    st = withDefaults(st);
    const ent = sum(rows.filter((r) => r.tipo === 'Entrada' && r.categoria !== 'Aporte'), (r) => r.valor);
    const sai = sum(rows.filter((r) => r.tipo === 'Saída' && r.categoria !== 'Repasse'), (r) => r.valor);
    const lucro = ent - sai;
    const partilha = Math.max(0, lucro) * (Number(st.rateio.lucro) || 0) / 100;
    const pj = (Number(st.cotaJulia) || 0) / 100;
    const rep = (quem) => sum(rows.filter((r) => r.tipo === 'Saída' && r.categoria === 'Repasse' && new RegExp(quem, 'i').test(r.para || '')), (r) => r.valor);
    return {
      entradas: ent, saidas: sai, lucro, partilha,
      julia: { direito: partilha * pj, repassado: rep('julia') },
      vinicius: { direito: partilha * (1 - pj), repassado: rep('vin') },
      reinvest: ['insumos', 'equipamentos', 'caixa'].map((k) => [k, Math.max(0, lucro) * (Number(st.rateio[k]) || 0) / 100])
    };
  }

  const doMes = (rows, mes) => rows.filter((r) => ym(r.data) === mes);
  window.DC = { CATEGORIAS, withDefaults, resultado, doMes };
})();
