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
export type DebtorEvent = {
  id: string;
  createdAt: string;
  operator: string | null;
  cajaNumber: number | null;
  note: string;
  amount: number;
  container: ContainerBalance | null;
};
export type DebtorDetail = { client: Debtor; history: DebtorEvent[] };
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
