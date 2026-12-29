// Positive amounts and counts are owed to the store. Negative balances favor the customer.
export type ContainerKind = 'BOTTLE' | 'CRATE';
export type ContainerBalance = { kind: ContainerKind; label: string; quantity: number };
export type Debtor = {
  id: string;
  name: string;
  alias: string | null;
  phone: string | null;
  balance: number;
  dueDate: string | null;
  uncollectible: boolean;
  containers: ContainerBalance[];
};
export type DebtorTicketSettings = {
  businessName: string;
  address: string | null;
  phone: string | null;
  ticketFooter: string | null;
};
export type DebtorOrderItem = {
  id: string;
  productId: string;
  quantity: number;
  listPrice?: string | number;
  unitSurcharge?: string | number | null;
  surchargeReason?: string | null;
  unitPrice: string | number;
  subtotal: string | number;
  description: string | null;
  product: { name: string; sku: string | null; barcode: string | null };
};
export type DebtorOrderPayment = {
  id: string;
  method: 'CASH' | 'CARD' | 'QR' | 'TRANSFER' | 'ACCOUNT';
  amount: string | number;
  surcharge: string | number;
};
export type DebtorOrderInvoice = {
  id: string;
  status: 'PENDING' | 'ISSUED' | 'ERROR';
  puntoDeVenta: number;
  numero: number | null;
  cae: string | null;
  caeVto: string | null;
  isMock: boolean;
  arcaErrorMsg: string | null;
};
export type DebtorOrder = {
  id: string;
  orderNumber: number;
  client?: { name: string } | null;
  total: string | number;
  channel: string;
  status: string;
  createdAt: string;
  items: DebtorOrderItem[];
  payments: DebtorOrderPayment[];
  invoice?: DebtorOrderInvoice;
};
export type DebtorEvent = {
  id: string;
  createdAt: string;
  operator: string | null;
  cajaNumber: number | null;
  note: string;
  amount: number;
  container: ContainerBalance | null;
  order: DebtorOrder | null;
};
export type DebtorDetail = {
  client: Debtor;
  settings: DebtorTicketSettings;
  history: DebtorEvent[];
};
export type DebtorAction = {
  clientRequestId: string;
  sessionId?: string;
  cajaNumber?: number;
} & (
  | { action: 'CREATE'; name: string; alias?: string; phone?: string }
  | { action: 'CHARGE'; clientId: string; amount: number; note: string; dueDate?: string }
  | { action: 'CONTAINER'; clientId: string; container: ContainerBalance; note: string }
  | { action: 'ADJUST'; clientId: string; amount: number; note: string }
  | { action: 'STATUS'; clientId: string; uncollectible: boolean; dueDate: string | null; note: string }
  | { action: 'IMPORT'; clientId: string; importKey: string; amount: number; container?: ContainerBalance; uncollectible: boolean; note: string }
);

type RawDebtorOrder = {
  id: string;
  orderNumber: number;
  total: string | number;
  channel: string;
  status: string;
  createdAt: Date | string;
  items: Array<{
    id: string;
    productId: string;
    quantity: number;
    listPrice?: string | number | null;
    unitSurcharge?: string | number | null;
    surchargeReason?: string | null;
    unitPrice: string | number;
    subtotal: string | number;
    description: string | null;
    product: { name: string; sku: string | null; barcode: string | null } | null;
  }>;
  payments: Array<{
    id: string;
    method: DebtorOrderPayment['method'];
    amount: string | number;
    surcharge: string | number;
  }>;
  invoices?: Array<{
    id: string;
    status: DebtorOrderInvoice['status'];
    puntoDeVenta: number;
    numero: number | null;
    cae: string | null;
    caeVto: Date | string | null;
    isMock: boolean;
    arcaErrorMsg: string | null;
  }>;
};

export function serializeDebtorOrder(raw: RawDebtorOrder, clientName: string): DebtorOrder {
  const inv = raw.invoices?.find((i) => i.status === 'ISSUED') ?? raw.invoices?.[0];
  return {
    id: raw.id,
    orderNumber: raw.orderNumber,
    client: { name: clientName },
    total: raw.total,
    channel: raw.channel,
    status: raw.status,
    createdAt: raw.createdAt instanceof Date ? raw.createdAt.toISOString() : raw.createdAt,
    items: raw.items.map((it) => ({
      id: it.id,
      productId: it.productId,
      quantity: it.quantity,
      listPrice: it.listPrice ?? undefined,
      unitSurcharge: it.unitSurcharge,
      surchargeReason: it.surchargeReason,
      unitPrice: it.unitPrice,
      subtotal: it.subtotal,
      description: it.description,
      product: it.product ?? { name: it.description ?? 'Producto', sku: null, barcode: null },
    })),
    payments: raw.payments.map((p) => ({
      id: p.id,
      method: p.method,
      amount: p.amount,
      surcharge: p.surcharge,
    })),
    invoice: inv
      ? {
          id: inv.id,
          status: inv.status,
          puntoDeVenta: inv.puntoDeVenta,
          numero: inv.numero,
          cae: inv.cae,
          caeVto: inv.caeVto instanceof Date ? inv.caeVto.toISOString() : inv.caeVto,
          isMock: inv.isMock,
          arcaErrorMsg: inv.arcaErrorMsg,
        }
      : undefined,
  };
}

export function debtorEventTitle(event: Pick<DebtorEvent, 'note' | 'order'>): string {
  const note = event.note.trim();
  if (!event.order) return note || 'Movimiento de cuenta';
  const doc = `${event.order.channel === 'DISTRIBUIDORA' ? 'Pedido' : 'Ticket'} #${event.order.orderNumber}`;
  if (!note || note.toLowerCase() === 'cargo por pedido') return doc;
  return `${note} · ${doc}`;
}
