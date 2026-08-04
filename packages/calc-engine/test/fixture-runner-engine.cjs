module.exports = {
  createCalcEngine: () => ({
    async loadWorkbook(def) {
      const cell = def.sheets
        .flatMap((sheet) => sheet.cells)
        .find((candidate) => candidate.formula);
      return { target: cell.addr, formula: cell.formula, value: 10, disposed: false };
    },
    async recalcAll() {
      return new Map();
    },
    getValue(session) {
      return session.value;
    },
    dispose(session) {
      session.disposed = true;
    },
  }),
};
