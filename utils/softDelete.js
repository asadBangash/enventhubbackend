const notDeleted = (where = {}) => ({ ...where, deletedAt: null });

const softDeleteNow = () => new Date();

module.exports = { notDeleted, softDeleteNow };