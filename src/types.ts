export interface AppState {
  mainType: string;
  subType: string;
  urgency: string | null;
  baseHours: number;
  addons: string[];
  template: string;
  language: 'ms' | 'en';
  softcopyLang: string;
  clLangs: string[];
  resumeLangs: string[];
  isEditMode: boolean;
  extraHours: number;
  customDoc: string;
  scriptUrl?: string;
  name?: string;
  phone?: string;
  spreadsheetId: string;
  timestamp?: number;
  historyId?: string;
  customerName?: string;
  customerPhone?: string;
  customerOrder?: string;
  customerTemplate?: string;
  customerBahasa?: string;
  customerAddOn?: string;
  customerSumber?: string;
  customerJenis?: string;
  customerDue?: string;
  customerDueManual?: boolean;
  dueTimestamp?: number;
  hasNotified?: boolean;
  hasDueAlerted?: boolean;
  isDelivered?: boolean;
  customerInfo?: string;
  orderLink?: string;
  googleSheetLink?: string;
  orderId?: string;
  price?: number;
  itemPrice?: number;
  harga?: number;
  bayaran?: number;
  hasThreeHourChecked?: boolean;
  threeHourAlerted?: boolean;
  syncStatus?: 'saved_locally' | 'queued' | 'syncing' | 'synced' | 'failed' | 'sent_unverified';
  syncOrderWritePending?: boolean;
  syncLastAttempt?: number;
  syncLastSuccess?: number;
  syncFailCount?: number;
  isDueInvalid?: boolean;
  dashboardFilterMonth?: string;
  dashboardFilterYear?: string;
  lastModifiedLocally?: number;
  isDeleted?: boolean;
  previousOrderIds?: string[];
}

export type ViewType = 'home' | 'resume-type' | 'resume-form-fields' | 'general-form' | 'confirmation' | 'output' | 'history' | 'customer-info' | 'dashboard' | 'contacts-sync' | 'others';

export interface OrderHistoryItem {
  id: string;
  timestamp: number;
  state: AppState;
  messages: string[];
  data?: any;
  type?: string;
}

export const INITIAL_STATE: AppState = {
  mainType: '',
  subType: '',
  urgency: null,
  baseHours: 0,
  addons: [],
  template: '',
  language: 'ms',
  softcopyLang: 'Melayu',
  clLangs: ['Melayu'],
  resumeLangs: ['Melayu'],
  isEditMode: false,
  extraHours: 0,
  customDoc: '',
  spreadsheetId: '1kUAJYUVhr9bPYErtpnohpvuGGyhBSvJyEOIyzEFivJo',
  customerName: '',
  customerPhone: '',
  customerOrder: '',
  customerTemplate: '',
  customerBahasa: '',
  customerAddOn: '',
  customerJenis: '',
  customerDue: '',
  dueTimestamp: 0,
  hasNotified: false,
  hasDueAlerted: false,
  isDelivered: false,
  customerInfo: '',
  orderLink: '',
  googleSheetLink: '',
  orderId: '',
  hasThreeHourChecked: false,
  threeHourAlerted: false,
  isDueInvalid: false,
  dashboardFilterMonth: String(new Date().getMonth() + 1).padStart(2, '0'),
  dashboardFilterYear: new Date().getFullYear().toString(),
  isDeleted: false,
};
