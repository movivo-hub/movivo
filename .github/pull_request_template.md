## O que muda

<!-- 1 a 3 frases. Uma responsabilidade por PR. -->

## Por que

## Como testar

<!-- Passos para conferir localmente ou no ambiente. -->

---

### Checklist

- [ ] Título do PR em Conventional Commits, em português (`tipo(escopo): descrição`). Vira o commit na main.
- [ ] Toda linha nova ou alterada tem teste (o CI exige 100% no código novo).
- [ ] Nenhum segredo no código; configuração sensível só por arquivo `*_FILE`.
- [ ] Nenhum dado real de pessoa em seed, fixture ou teste.

### Regras que este PR toca (marque as que se aplicam)

- [ ] Banco: runtime só via PgBouncer, `movivo_app` sem `BYPASSRLS` nem dono de tabela.
- [ ] Dado pessoal (telefone, saúde) nunca em log aberto.
- [ ] Texto para o aluno sem "diagnóstico", "tratamento", "cura" ou "resultado garantido".
- [ ] Migração de banco (conferir se é reversível e se não apaga dado).
- [ ] Nenhuma das acima.
