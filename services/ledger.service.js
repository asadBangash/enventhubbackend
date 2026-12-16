const writeLedger = (tx, entry) =>
  tx.financialLedger.create({
    data: {
      bookingId: entry.bookingId ?? null,
      userId: entry.userId ?? null,
      entryType: entry.entryType,
      direction: entry.direction,
      amount: entry.amount,
      currency: entry.currency || "PKR",
      reference: entry.reference ?? null,
      meta: entry.meta ? JSON.stringify(entry.meta) : null,
    },
  });

module.exports = { writeLedger };