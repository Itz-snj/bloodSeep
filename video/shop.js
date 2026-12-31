class Order { constructor(id) { this.id = id; this.note = 'order number ' + id } }

globalThis.orders = []
globalThis.auditLog = []

for (let id = 0; id < 100000; id++) {
  const order = new Order(id)
  orders.push(order)
  auditLog.push(order)
}
