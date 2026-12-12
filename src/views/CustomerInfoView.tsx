import { getLetterQuote, getResumeQuote, hasResumeBudgetMarker, RESUME_BUDGET_LABEL, resumeTier, withResumeBudgetMarker } from '../utils/resumePricing';
import { SUMBER_OPTIONS, normalizeSumber, parseSumberFromText } from '../utils/sumber';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCcw, Save, Check, ExternalLink, LogOut, AlertCircle, ChevronDown, History, Trash2, Clock as ClockIcon } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useAppContext } from '../AppContext';
import { autoPrefixUsernameAt, formatPhoneUniversal, parseDateStringToTimestamp, normalizeUrgencyForSheet, deduplicateHistoryList, isTemporaryOrderId, normalizeNameStr, normalizePhoneDigits, parsePhoneAndUsername, parseMainType, isEditOrderValue } from '../utils';
import { getActiveScriptUrl, resolveSpreadsheetIdForYear, isValidAppsScriptUrl, postToGoogleScript, deleteSavedOrderFromCloud } from '../utils/cloudConfig';
import { Toast } from '../components/Toast';
import { SetupHelper } from '../components/SetupHelper';
import { cn } from '../cn';
import { safeGetLocalStorageJSON, safeSetLocalStorageJSON, safeRemoveLocalStorage } from '../utils/storage';
import { generateOrderId, getSuggestedOrderDue } from '../utils/orderSubmission';

export function CustomerInfoView() {
  const { appLanguage, state, setState, goHome, changeTab, setHistoryDeliveryFilter, setHistoryPendingTimeFilter, viewStack, updateOrderHistoryState, updateSpecificHistoryItem, addToOfflineQueue, saveAsDraft: contextSaveAsDraft, deleteDraft, drafts, history, setHistory, resetOrderForm, deleteOrderFromHistory, deleteLocalOrderFromHistory, deletedOrderIds } = useAppContext();
  const isActive = viewStack[viewStack.length - 1] === 'customer-info';

  const computeInitialValues = useCallback(() => {

    let initOrder = '';
    if (state.mainType === 'Edit Resume') {
      initOrder = 'Edit Resume';
    } else if (state.mainType === 'Resume') {
      initOrder = state.isEditMode ? 'Edit Resume' : 'Resume';
    } else if (state.mainType === 'Surat') {
      initOrder = 'Surat';
    } else if (state.mainType === 'Edit PDF') {
      initOrder = 'Edit PDF';
    } else if (state.mainType === 'Lain-lain') {
      initOrder = 'Lain2';
    }

    let initBahasa = '';
    const isNewResume = state.mainType === 'Resume' && !state.isEditMode;
    const isSurat = state.mainType === 'Surat';
    const isLainLain = state.mainType === 'Lain-lain';
    
    // Only prefill if the user went through a flow that asks for language
    if (isNewResume || isSurat || isLainLain) {
      if (Array.isArray(state.resumeLangs)) {
        if (state.resumeLangs.length === 2) initBahasa = '2 bahasa';
        else if (state.resumeLangs.length === 1) initBahasa = state.resumeLangs[0];
      }
    }

    const savedUrgency = state.customerJenis?.trim() || state.urgency?.trim();
    const isBudget = (state.customerOrder || initOrder) === 'Resume' &&
      (resumeTier(savedUrgency) === 'bajet' || hasResumeBudgetMarker(state.customerAddOn));
    const initJenis = isBudget ? RESUME_BUDGET_LABEL : (savedUrgency ? normalizeUrgencyForSheet(savedUrgency) : '');

    const suggestedDue = initJenis
      ? getSuggestedOrderDue(state, state.customerOrder || initOrder, initJenis, state.timestamp || Date.now())
      : undefined;

    let initTemplate = '';
    if (state.mainType === 'Resume' && !state.isEditMode) {
      initTemplate = state.template || '';
    }

    let initAddOnList: string[] = [];
    if (state.addons && Array.isArray(state.addons)) {
      state.addons.forEach((a: string) => {
        if (a === 'Soft Copy Word') {
          if (state.softcopyLang === 'English') initAddOnList.push('Editable softcopy BI');
          else if (state.softcopyLang === 'Melayu') initAddOnList.push('Editable softcopy BM');
          else initAddOnList.push('Editable softcopy BI'); 
        } else if (a === 'Soft Copy Dua Bahasa') {
          initAddOnList.push('Editable softcopy BM', 'Editable softcopy BI');
        } else if (a === 'Cover Letter') {
          if (state.clLangs && Array.isArray(state.clLangs)) {
            if (state.clLangs.includes('English')) initAddOnList.push('Cover Letter BI');
            if (state.clLangs.includes('Melayu')) initAddOnList.push('Cover Letter BM');
          }
        } else if (a === 'ATS Resume' || a === 'ATS') {
          initAddOnList.push('ATS');
        } else {
          initAddOnList.push(a);
        }
      });
    }
    const initAddOn = initAddOnList.join(', ');

    const validDropdownOptions = [
      'Editable softcopy BI',
      'Editable softcopy BM',
      'ATS',
      'Cover Letter BI',
      'Cover Letter BM',
      'Resign Letter',
      'Fail',
      'Nota Temuduga',
      'Pakej Temuduga Kerajaan'
    ];

    let initAddOnDropdown = '';
    const addOnToCheck = String(state.customerAddOn || initAddOn).trim();
    if (addOnToCheck) {
      if (validDropdownOptions.includes(addOnToCheck)) {
        initAddOnDropdown = addOnToCheck;
      } else {
        const normalizedCheck = addOnToCheck.toLowerCase();
        const found = validDropdownOptions.find(opt => {
          const normOpt = opt.toLowerCase();
          return normalizedCheck.includes(normOpt) || normOpt.includes(normalizedCheck);
        });
        if (found) {
          initAddOnDropdown = found;
        } else {
          const parts = addOnToCheck.split(',').map(p => p.trim().toLowerCase());
          const matchPart = validDropdownOptions.find(opt => parts.includes(opt.toLowerCase()));
          if (matchPart) {
            initAddOnDropdown = matchPart;
          }
        }
      }
    }

    let initDue = '';
    if (state.isDueInvalid) {
      const originalDue = (state.customerDue || '').toString().trim();
      if (originalDue) {
        initDue = originalDue; // Keep the "wrong" text as requested
      } else {
        // Build suggested date based on filters
        const d = new Date();
        const y = state.dashboardFilterYear || d.getFullYear().toString();
        const m = state.dashboardFilterMonth && state.dashboardFilterMonth !== 'all' 
          ? state.dashboardFilterMonth.padStart(2, '0') 
          : (d.getMonth() + 1).toString().padStart(2, '0');
        
        // Time keep empty as requested
        initDue = ` /${m}/${y}`;
      }
    } else {
      initDue = state.customerDue || suggestedDue?.text || '';
    }

    const preservedPermanentId =
      !isTemporaryOrderId(state.orderId)
        ? String(state.orderId).trim()
        : (!isTemporaryOrderId(state.historyId) ? String(state.historyId).trim() : '');
    const initOrderIdResolved = preservedPermanentId || generateOrderId();

    const isBrandNewOrder = !state.historyId && !state.isEditMode;

    return { 
      initName: isBrandNewOrder ? '' : (state.customerName || (state as any).name || ''),
      initPhone: isBrandNewOrder ? '' : (state.customerPhone || (state as any).phone || ''),
      initOrder: isBrandNewOrder ? initOrder : (state.customerOrder ? String(state.customerOrder) : initOrder), 
      initBahasa: isBrandNewOrder ? initBahasa : (state.customerBahasa ? String(state.customerBahasa) : initBahasa), 
      initType: state.mainType || 'Resume',
      initSubType: state.subType || '',
      initUrgency: state.urgency || 'normal',
      initJenis,
      initDue: isBrandNewOrder ? initDue : (state.customerDue ? String(state.customerDue) : initDue), 
      initDueTimestamp: state.dueTimestamp || suggestedDue?.timestamp || 0,
      initDueClockShifted: !state.customerDue && !state.dueTimestamp && Boolean(suggestedDue?.clockShifted),
      initDueManual: state.customerDueManual ?? Boolean(state.customerDue || state.isDueInvalid),
      initTemplate: isBrandNewOrder ? initTemplate : (state.customerTemplate || initTemplate), 
      initAddOn: withResumeBudgetMarker(isBrandNewOrder ? initAddOn : (state.customerAddOn || initAddOn), false),
      initAddOnDropdown,
      initInfo: isBrandNewOrder ? '' : (state.customerInfo || ''),
      initSumber: isBrandNewOrder ? '' : normalizeSumber(state.customerSumber),
      initLink: isBrandNewOrder ? '' : (state.googleSheetLink || state.orderLink || ''),
      initOrderId: initOrderIdResolved,
      initPrice: (isBrandNewOrder || (state.price === undefined && !state.customerName && !state.customerPhone))
        ? String(isNewResume ? getResumeQuote(initJenis, initBahasa === '2 bahasa', state.addons || [], initTemplate) ?? '' : '')
        : String(state.price ?? ''),
    };
  }, [state, appLanguage]);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [info, setInfo] = useState('');
  const [link, setLink] = useState('');
  
  const [order, setOrder] = useState('');
  const [template, setTemplate] = useState('');
  const [bahasa, setBahasa] = useState('');
  const [addOn, setAddOn] = useState('');
  const [jenis, setJenis] = useState('');
  const [sumber, setSumber] = useState('');
  const [due, setDue] = useState('');
  const [dueTimestamp, setDueTimestamp] = useState(0);
  const [dueManual, setDueManual] = useState(false);
  const dueStartRef = useRef(Date.now());
  const [orderId, setOrderId] = useState('');
  const [price, setPrice] = useState('');
  const suggestedResumePrice = order === 'Resume' ? getResumeQuote(jenis, bahasa === '2 bahasa', addOn.split(','), template) : undefined;
  // One-page price for an official letter; shown as a hint only because the page count is not known here.
  const suggestedLetterPrice = order === 'Surat' ? getLetterQuote(jenis, bahasa === '2 bahasa') : undefined;
  const [dueClockShifted, setDueClockShifted] = useState(false);
  const [isAddOnOpen, setIsAddOnOpen] = useState(false);
  const addOnRef = useRef<HTMLDivElement>(null);

  const [spreadsheetId, setSpreadsheetId] = useState(state.spreadsheetId);
  const [isSaving, setIsSaving] = useState(false);
  const [submitStatus, setSubmitStatus] = useState<'pending' | 'synced' | 'local' | 'queued' | 'unverified' | 'failed' | null>(null);
  const submittedOrderRef = useRef('');
  const saved = submitStatus !== null;
  const [errorMsg, setErrorMsg] = useState('');
  const [isInIframe, setIsInIframe] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [showToast, setShowToast] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [showRepeatHistory, setShowRepeatHistory] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteModalError, setDeleteModalError] = useState('');

  const matchingPastOrders = React.useMemo(() => {
    if (!history || !Array.isArray(history)) return [];
    const cleanPhone = normalizePhoneDigits(phone);
    const cleanName = normalizeNameStr(name);
    if (!cleanPhone && !cleanName) return [];
    const deletedSet = new Set(deletedOrderIds);
    const currentOrderId = String(orderId || state.orderId || '').trim();

    return history.filter(item => {
      if (item.state?.isDeleted) return false;
      const itemIds = [item.id, item.state?.orderId, item.state?.historyId, ...(item.state?.previousOrderIds || [])]
        .map(v => String(v || '').trim())
        .filter(Boolean);
      if (itemIds.some(id => deletedSet.has(id))) return false;
      if (state.historyId && item.id === state.historyId) return false;
      if (currentOrderId && itemIds.includes(currentOrderId)) return false;

      const hPhone = normalizePhoneDigits(item.state?.customerPhone || item.state?.phone);
      const hName = normalizeNameStr(item.state?.customerName || item.state?.name);

      const phoneMatch = cleanPhone && hPhone && (hPhone === cleanPhone || (hPhone.length >= 7 && cleanPhone.length >= 7 && (hPhone.includes(cleanPhone) || cleanPhone.includes(hPhone))));
      const nameMatch = cleanName && hName && hName === cleanName;

      return phoneMatch || nameMatch;
    });
  }, [history, deletedOrderIds, phone, name, state.historyId, state.orderId, orderId]);
  
  // Form session recovery state
  const [showResumeBanner, setShowResumeBanner] = useState(false);
  const [hasSubmittedAttempt, setHasSubmittedAttempt] = useState(false);
  const isInitializingRef = useRef(true);
  const adoptingDraftRef = useRef(false);
  const isSubmittedRef = useRef(false);

  const clearAllFields = () => {
    setName('');
    setPhone('');
    setInfo('');
    setLink('');
    setOrder('');
    setTemplate('');
    setBahasa('');
    setAddOn('');
    setJenis('');
    setSumber('');
    setDue('');
    setDueTimestamp(0);
    setDueManual(false);
    dueStartRef.current = Date.now();
    setOrderId('');
    setPrice('');
    setHasSubmittedAttempt(false);
    
    resetOrderForm();
  };

  const showToastMessage = (msg: string) => {
    setToastMsg(msg);
    setShowToast(true);
    setTimeout(() => setShowToast(false), 3000);
  };

  useEffect(() => {
    try {
      setIsInIframe(window.self !== window.top);
    } catch (e) {
      setIsInIframe(true);
    }
  }, []);

  // Re-compute when navigating here or state changes
  useEffect(() => {
    if (!isActive) {
      isSubmittedRef.current = false;
      submittedOrderRef.current = '';
      setSubmitStatus(null);
      setShowResumeBanner(false);
      return;
    }

    // Giving this already-open form its first draft ID should not clear validation or user input.
    if (adoptingDraftRef.current && state.historyId?.startsWith('draft_')) {
      adoptingDraftRef.current = false;
      isInitializingRef.current = false;
      return;
    }

    // Do not re-initialize while showing the post-submit confirmation screen
    if (isSubmittedRef.current) {
      return;
    }

    isInitializingRef.current = true;
    setSubmitStatus(null);
    setIsSaving(false);
    setIsDeleting(false);
    setShowDeleteConfirm(false);
    setDeleteModalError('');
    setErrorMsg('');
    setHasSubmittedAttempt(false);
    setShowResumeBanner(false);

    const initVals = computeInitialValues();
    setName(initVals.initName);
    setPhone(initVals.initPhone);
    setInfo(initVals.initInfo);
    setLink(initVals.initLink);
    setOrder(initVals.initOrder);
    setTemplate(initVals.initTemplate);
    setBahasa(initVals.initBahasa);
    setAddOn(initVals.initAddOn);
    setJenis(initVals.initJenis);
    setSumber(initVals.initSumber);
    setDue(initVals.initDue);
    setDueTimestamp(initVals.initDueTimestamp);
    setDueManual(initVals.initDueManual);
    setDueClockShifted(initVals.initDueClockShifted);
    dueStartRef.current = state.timestamp || Date.now();
    setOrderId(initVals.initOrderId);
    setPrice(initVals.initPrice);
    setSpreadsheetId(state.spreadsheetId);

    if (!state.historyId && !state.isEditMode) {
      safeRemoveLocalStorage('customer_form_progress');
    } else {
      // Only restore unsaved progress if it belongs to the exact same order session
      const data = safeGetLocalStorageJSON<Record<string, any> | null>('customer_form_progress', null);
      if (data && (data.historyId || '') === (state.historyId || '')) {
        const hasUnsavedData = (data.name && data.name.trim()) || 
                               (data.phone && data.phone.trim()) || 
                               (data.info && data.info.trim()) || 
                               (data.link && data.link.trim());
        
        if (hasUnsavedData) {
          const isDifferent = data.name !== initVals.initName ||
                              data.phone !== initVals.initPhone ||
                              data.info !== initVals.initInfo ||
                              data.link !== initVals.initLink ||
                              data.order !== initVals.initOrder ||
                              data.template !== initVals.initTemplate ||
                              data.bahasa !== initVals.initBahasa ||
                              data.addOn !== initVals.initAddOn ||
                              data.jenis !== initVals.initJenis ||
                              data.due !== initVals.initDue;
          
          if (isDifferent) {
            setShowResumeBanner(true);
          }
        }
      } else if (data) {
        safeRemoveLocalStorage('customer_form_progress');
      }
    }

    const timer = setTimeout(() => {
      isInitializingRef.current = false;
    }, 500);
    return () => clearTimeout(timer);
  }, [isActive, state.historyId, state.timestamp]); // fetch when mounted or when switching orders

  const handleResumeProgress = () => {
    const data = safeGetLocalStorageJSON<Record<string, any> | null>('customer_form_progress', null);
    if (data) {
      if (data.name !== undefined) setName(data.name);
      if (data.phone !== undefined) setPhone(data.phone);
      if (data.info !== undefined) setInfo(data.info);
      if (data.link !== undefined) setLink(data.link);
      if (data.order !== undefined) setOrder(data.order);
      if (data.template !== undefined) setTemplate(data.template);
      if (data.bahasa !== undefined) setBahasa(data.bahasa);
      if (data.addOn !== undefined) setAddOn(data.addOn);
      if (data.jenis !== undefined) {
        const savedUrgency = String(data.jenis ?? '').trim();
        setJenis(resumeTier(savedUrgency) === 'bajet' ? RESUME_BUDGET_LABEL : (savedUrgency ? normalizeUrgencyForSheet(savedUrgency) : ''));
      }
      if (data.due !== undefined) {
        setDue(data.due);
        setDueManual(data.dueManual ?? Boolean(data.due));
      }
      if (data.dueTimestamp !== undefined) setDueTimestamp(data.dueTimestamp);
      if (data.orderId !== undefined) setOrderId(data.orderId);
      if (data.sumber !== undefined) setSumber(data.sumber);
      if (data.price !== undefined) setPrice(data.price);
      
      showToastMessage(appLanguage === 'ms' ? 'Kemajuan borang telah dipulihkan!' : 'Form progress restored!');
    }
    setShowResumeBanner(false);
  };

  const handleDismissProgress = () => {
    safeRemoveLocalStorage('customer_form_progress');
    setShowResumeBanner(false);
  };

  const resolveOrderFields = (orderVal: string) => {
    const trimmed = String(orderVal || '').trim();
    if (!trimmed) return {};
    if (trimmed === 'Edit Resume') return { mainType: 'Resume', isEditMode: true };
    if (trimmed === 'Resume') return { mainType: 'Resume', isEditMode: false };
    if (trimmed === 'Edit PDF') return { mainType: 'Edit PDF', isEditMode: true };
    if (trimmed === 'Surat') return { mainType: 'Surat', isEditMode: false };
    if (trimmed === 'Lain2') return { mainType: 'Lain-lain', isEditMode: false };
    return { mainType: parseMainType(trimmed), isEditMode: isEditOrderValue(trimmed) };
  };

  const saveCustomerDraft = () => {
    const savedDraft = contextSaveAsDraft({
      customerName: name,
      customerPhone: phone,
      customerOrder: order,
      ...resolveOrderFields(order),
      customerTemplate: template,
      customerBahasa: bahasa,
      customerAddOn: addOn,
      customerJenis: jenis,
      customerSumber: sumber,
      customerDue: due,
      customerDueManual: dueManual,
      dueTimestamp,
      customerInfo: info,
      orderLink: link,
      googleSheetLink: link,
      orderId,
      price: price.trim() && Number.isFinite(Number(price)) ? Number(price) : undefined,
    });
    if (savedDraft) {
      if (!state.historyId) adoptingDraftRef.current = true;
      showToastMessage(appLanguage === 'ms' ? 'Draf disimpan pada peranti ini.' : 'Draft saved on this device.');
    }
  };

  const handleSaveDraft = saveCustomerDraft;

  // Debounced Auto-Save
  useEffect(() => {
    const hasTypedContent = Boolean(name.trim() || phone.trim() || info.trim() || link.trim() || price.trim());
    if (isActive && !isInitializingRef.current && !isSubmittedRef.current && !saved && !showResumeBanner && hasTypedContent) {
      const timer = setTimeout(() => {
        saveCustomerDraft();
      }, 5000); 
      return () => clearTimeout(timer);
    }
  }, [name, phone, order, template, bahasa, addOn, jenis, due, dueManual, info, link, orderId, price, isActive, saved, showResumeBanner]);

  // Save form progress to localStorage with a debounce
  useEffect(() => {
    if (isActive && !showResumeBanner && !isInitializingRef.current && !isSubmittedRef.current && !saved) {
      const timer = setTimeout(() => {
        const data = {
          historyId: state.historyId || '',
          name,
          phone,
          info,
          link,
          order,
          template,
          bahasa,
          addOn,
          jenis,
          due,
          dueManual,
          dueTimestamp,
          orderId,
          price,
          sumber,
          savedAt: Date.now()
        };
        safeSetLocalStorageJSON('customer_form_progress', data);
      }, 1000); // 1s debounce to align updates nicely
      return () => clearTimeout(timer);
    }
  }, [name, phone, info, link, order, template, bahasa, addOn, jenis, due, dueManual, dueTimestamp, orderId, price, sumber, isActive, showResumeBanner, saved, state.historyId]);

  const applySuggestedDue = (urgency: string, orderType = order) => {
    const suggested = getSuggestedOrderDue(state, orderType, urgency, dueStartRef.current);
    setDue(suggested.text);
    setDueTimestamp(suggested.timestamp);
    setDueClockShifted(suggested.clockShifted);
  };

  const activeOrderId = String(orderId || state.orderId || '').trim();
  const savedOrder = history.find((item) => {
    if (item.state?.isDeleted) return false;
    const itemId = String(item.id || '').trim();
    const itemOrderId = String(item.state?.orderId || '').trim();
    const prevIds = Array.isArray(item.state?.previousOrderIds) ? item.state.previousOrderIds : [];
    if (state.historyId && itemId === String(state.historyId).trim()) return true;
    if (activeOrderId && (itemId === activeOrderId || itemOrderId === activeOrderId || prevIds.includes(activeOrderId))) return true;
    return false;
  });
  const savedDraft = drafts.find((d) => {
    if (state.historyId && d.id === state.historyId) return true;
    if (activeOrderId && String(d.data?.orderId || '').trim() === activeOrderId) return true;
    return false;
  });
  const deleteCustomerName = String(savedOrder?.state?.customerName || state.customerName || name || '').trim();
  const deleteCustomerPhone = String(savedOrder?.state?.customerPhone ?? state.customerPhone ?? phone ?? '').trim();
  const deleteCustomerDue = String(
    savedOrder?.state?.customerDue ?? (state.isEditMode ? (state.customerDue ?? '') : due) ?? ''
  ).trim();
  const deleteCustomerOrder = String(savedOrder?.state?.customerOrder || state.customerOrder || order || '').trim();
  const { date: parsedDueDate } = parseDateStringToTimestamp(deleteCustomerDue || due, 0);
  const fallbackYear = parsedDueDate ? String(parsedDueDate.getFullYear()) : '';
  const resolvedDeleteSpreadsheetId =
    savedOrder?.state?.spreadsheetId ||
    state.spreadsheetId ||
    spreadsheetId ||
    (fallbackYear ? resolveSpreadsheetIdForYear(fallbackYear, '') : '');
  const resolvedDeleteScriptUrl =
    savedOrder?.state?.scriptUrl ||
    state.scriptUrl ||
    getActiveScriptUrl(resolvedDeleteSpreadsheetId);
  const storedOrderId = String(savedOrder?.state?.orderId || state.orderId || '').trim();
  const syncFallbackKey = deleteCustomerName
    ? `SYNC-${deleteCustomerName}-${deleteCustomerPhone}-${deleteCustomerDue}`
        .replace(/\s+/g, '-')
        .replace(/[^a-zA-Z0-9-]/g, '')
    : '';
  const deleteTargetId = String(
    storedOrderId || savedOrder?.id || state.historyId || syncFallbackKey || activeOrderId || ''
  ).trim();
  const localOnly = savedOrder?.state?.syncStatus === 'saved_locally';
  const hasCloudRecord = Boolean(
    !localOnly &&
    ((savedOrder && savedOrder.state?.syncStatus !== 'saved_locally') ||
      (!savedDraft && state.isEditMode)) &&
      resolvedDeleteSpreadsheetId &&
      isValidAppsScriptUrl(resolvedDeleteScriptUrl) &&
      (Boolean(deleteTargetId) || Boolean(deleteCustomerName))
  );
  const isEditingExistingOrder = Boolean(savedOrder || savedDraft || state.historyId || activeOrderId);
  const canDeleteOrder = Boolean(
    savedOrder ||
      savedDraft ||
      state.isEditMode ||
      activeOrderId ||
      name.trim() ||
      phone.trim() ||
      info.trim() ||
      link.trim() ||
      price.trim()
  );

  const openDeleteConfirm = () => {
    setDeleteModalError('');
    setShowDeleteConfirm(true);
  };

  const deleteOrderLabel = appLanguage === 'ms' ? 'Padam Tempahan' : 'Delete Order';
  const handleDeleteOrder = async (skipCloud = false) => {
    if (!canDeleteOrder || isSaving || isDeleting) return;

    isSubmittedRef.current = true;
    setIsDeleting(true);
    setErrorMsg('');
    setDeleteModalError('');
    try {
      if (!skipCloud && hasCloudRecord) {
        const cloudTarget = {
          id: savedOrder?.id || state.historyId || deleteTargetId,
          state: {
            ...(savedOrder?.state || {}),
            orderId: storedOrderId || syncFallbackKey || deleteTargetId,
            historyId: savedOrder?.state?.historyId || state.historyId,
            previousOrderIds: savedOrder?.state?.previousOrderIds || state.previousOrderIds,
            spreadsheetId: resolvedDeleteSpreadsheetId,
            scriptUrl: resolvedDeleteScriptUrl,
            customerName: deleteCustomerName,
            customerPhone: deleteCustomerPhone,
            customerDue: deleteCustomerDue,
            customerOrder: deleteCustomerOrder,
          },
        };
        await deleteSavedOrderFromCloud(cloudTarget, resolvedDeleteSpreadsheetId);
      }

      const parsedContact = parsePhoneAndUsername(deleteCustomerPhone);
      const sigPhone = parsedContact.phone
        ? normalizePhoneDigits(parsedContact.phone)
        : parsedContact.username.toLowerCase();
      const sigName = deleteCustomerName.toLowerCase().replace(/\s+/g, ' ');
      const sigType = deleteCustomerOrder.toLowerCase();
      const sigDue = deleteCustomerDue.toLowerCase();
      const signatureKey =
        sigName || sigPhone ? `sig:${[sigPhone, sigName, sigType, sigDue].join('|')}` : '';

      const extraBlacklist = [
        deleteTargetId,
        storedOrderId,
        activeOrderId,
        state.historyId,
        syncFallbackKey,
        signatureKey,
      ].filter(Boolean) as string[];

      if (localOnly && savedOrder) {
        const result = deleteLocalOrderFromHistory(savedOrder.id);
        if (result !== 'removed') {
          throw new Error(result === 'pending'
            ? (appLanguage === 'ms'
              ? 'Tempahan ini sedang menunggu penyelarasan. Semak statusnya sebelum memadam.'
              : 'This order is queued to sync. Check its status before deleting.')
            : (appLanguage === 'ms'
              ? 'Status tempahan sudah berubah. Semak tempahan dan cuba lagi.'
              : 'The order status changed. Check the order and try again.'));
        }
      } else if (savedOrder) {
        deleteOrderFromHistory(savedOrder.id, extraBlacklist);
      } else if (state.isEditMode || extraBlacklist.length > 0) {
        deleteOrderFromHistory(deleteTargetId, extraBlacklist);
      }

      if (savedDraft) {
        deleteDraft(savedDraft.id);
      }
      if (state.historyId) {
        deleteDraft(state.historyId);
      }

      safeRemoveLocalStorage('customer_form_progress');
      setShowDeleteConfirm(false);
      clearAllFields();
      goHome();
    } catch (error) {
      isSubmittedRef.current = false;
      setDeleteModalError(
        error instanceof Error
          ? error.message
          : (appLanguage === 'ms' ? 'Tempahan tidak dapat dipadamkan.' : 'The order could not be deleted.')
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSaveInfo = async () => {
    setHasSubmittedAttempt(true);
    if (!jenis) {
      saveCustomerDraft();
      setErrorMsg(appLanguage === 'ms' ? 'Sila pilih tahap urgensi.' : 'Please select an urgency level.');
      const el = document.getElementById('order-urgency');
      el?.focus();
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const trimmedPrice = String(price || '').trim();
    const numericPrice = Number(trimmedPrice);
    const isPriceMissing = !trimmedPrice || Number.isNaN(numericPrice) || numericPrice < 0;

    if (!name.trim() || !phone.trim() || isPriceMissing) {
      saveCustomerDraft();
      if (name.trim() && phone.trim() && isPriceMissing) {
        setErrorMsg(appLanguage === 'ms' ? 'Sila isi ruangan Harga (RM).' : 'Please fill the Price (RM) field.');
      } else {
        setErrorMsg(
          appLanguage === 'ms'
            ? 'Sila isi ruangan Nama Pelanggan, No. Telefon dan Harga (RM).'
            : 'Please fill Customer Name, Phone Number and Price (RM) fields.'
        );
      }
      const missingId = !name.trim() ? 'order-name' : (!phone.trim() ? 'order-phone' : 'order-price');
      const el = document.getElementById(missingId);
      el?.focus();
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    
    const { timestamp: parsedTimestamp, date: targetDate } = parseDateStringToTimestamp(due, 0);
    if (!parsedTimestamp) {
      saveCustomerDraft();
      setErrorMsg(appLanguage === 'ms' ? 'Sila masukkan tarikh siap yang sah.' : 'Please enter a valid due date.');
      const el = document.getElementById('order-due');
      el?.focus();
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    const convertingDraftId = state.historyId?.startsWith('draft_') ? state.historyId : undefined;

    const orderYear = String(targetDate.getFullYear());
    const resolvedSpreadsheetId = resolveSpreadsheetIdForYear(
      orderYear,
      spreadsheetId || state.spreadsheetId || ''
    );
    const resolvedWebhookUrl = getActiveScriptUrl(resolvedSpreadsheetId);
// Format phone first using our universal helper
const formattedPhone = formatPhoneUniversal(phone);
setPhone(formattedPhone);

let updatedInfo = info;
if (/(No\.?\s*Telefon(?:\s*\/\s*Username)?|Phone(?:\s*Number)?(?:\s*\/\s*Username)?|WhatsApp)\s*:\s*.*/i.test(info)) {
  updatedInfo = info.replace(
    /(No\.?\s*Telefon(?:\s*\/\s*Username)?|Phone(?:\s*Number)?(?:\s*\/\s*Username)?|WhatsApp)\s*:\s*.*/i,
    `$1: ${formattedPhone}`
  );
} else if (/(Username|User\s*ID)\s*:\s*.*/i.test(info)) {
  updatedInfo = info.replace(
    /(Username|User\s*ID)\s*:\s*.*/i,
    `$1: ${formattedPhone}`
  );
}

setInfo(updatedInfo);

const candidateOldIds = [
  orderId,
  state.orderId,
  state.historyId && !String(state.historyId).startsWith('draft_') ? state.historyId : '',
].map(v => String(v || '').trim()).filter(Boolean);

const oldIdToSend = String(orderId || state.orderId || '').trim();
let finalOrderId = String(orderId || '').trim();

// Check if we need to upgrade a temporary ID or empty ID to a permanent one
if (!finalOrderId || isTemporaryOrderId(finalOrderId)) {
  finalOrderId = generateOrderId();
  setOrderId(finalOrderId);
  console.log("Pre-upgraded ID client-side:", oldIdToSend || candidateOldIds[0] || '', "->", finalOrderId);
}

const replacedIdsSet = new Set<string>(
  Array.isArray(state.previousOrderIds) ? state.previousOrderIds : []
);
candidateOldIds.forEach(cid => {
  if (cid !== finalOrderId) replacedIdsSet.add(cid);
});
const previousOrderIds = Array.from(replacedIdsSet).slice(-20);

if (candidateOldIds.some(cid => cid !== finalOrderId)) {
  // Rename existing history item in local memory (so updateOrderHistoryState updates it instead of duplicating)
  setHistory(prev => {
    return prev.map(item => {
      const itemIdStr = String(item.id || '').trim();
      const itemOrderIdStr = String(item.state?.orderId || '').trim();
      if (
        (state.historyId && itemIdStr === String(state.historyId).trim()) ||
        candidateOldIds.includes(itemIdStr) ||
        candidateOldIds.includes(itemOrderIdStr)
      ) {
        return {
          ...item,
          id: finalOrderId,
          state: {
            ...item.state,
            orderId: finalOrderId,
            historyId: finalOrderId,
            ...(previousOrderIds.length > 0 ? { previousOrderIds } : {}),
          }
        };
      }
      return item;
    });
  });
}

    // Format name and template correctly
    const finalFormattedName = name.trim().replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.substring(1).toLowerCase());
    const finalFormattedTemplate = template.trim().toUpperCase();
    const finalJenis = normalizeUrgencyForSheet(jenis);
    const finalAddOn = withResumeBudgetMarker(addOn, order === 'Resume' && jenis === RESUME_BUDGET_LABEL);

    // Save the new values to global state + history with syncing status
    updateOrderHistoryState({
      customerName: finalFormattedName,
      customerPhone: formattedPhone,
      customerInfo: updatedInfo,
      orderLink: link,
      googleSheetLink: link,
      customerOrder: order,
      ...resolveOrderFields(order),
      customerTemplate: finalFormattedTemplate,
      customerBahasa: bahasa,
      customerAddOn: finalAddOn,
      customerJenis: finalJenis,
      customerSumber: sumber,
      customerDue: due,
      customerDueManual: dueManual,
      dueTimestamp: parsedTimestamp,
      hasNotified: false,
      orderId: finalOrderId,
      historyId: finalOrderId,
      ...(previousOrderIds.length > 0 ? { previousOrderIds } : {}),
      price: price ? parseFloat(price) : undefined,
      spreadsheetId: resolvedSpreadsheetId,
      scriptUrl: resolvedWebhookUrl,
      syncStatus: 'syncing',
      syncOrderWritePending: true,
    });
    if (convertingDraftId) deleteDraft(convertingDraftId);

    setDueTimestamp(parsedTimestamp);
    setErrorMsg('');
    setIsSaving(true);
    setSubmitStatus(null);

    try {
      // Columns: Checkbox, Nama, Phone Number, Order, Template, Bahasa, Add On, Jenis, Due, Link, Order ID, Bayaran, Sumber
      const orderRow = [
        Boolean(savedOrder?.state?.isDelivered ?? state.isDelivered),
        finalFormattedName,
        formattedPhone,
        order,
        finalFormattedTemplate || "",
        bahasa || "",
        finalAddOn,
        finalJenis,
        due,
        link || "",
        finalOrderId || "",
        price ? price.toString() : ""
      ].map(v => v == null ? "" : v);
      // Column M (Sumber) is sent only when filled in, so editing an order never blanks a source already in the sheet.
      if (sumber) orderRow.push(sumber);
      
      const monthNamesEn = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
      const monthNamesMs = ["Januari", "Februari", "Mac", "April", "Mei", "Jun", "Julai", "Ogos", "September", "Oktober", "November", "Disember"];
      
      // Send both language variants so the backend can try both if needed
      const targetSheetEn = `${monthNamesEn[targetDate.getMonth()]} ${targetDate.getFullYear()}`;
      const targetSheetMs = `${monthNamesMs[targetDate.getMonth()]} ${targetDate.getFullYear()}`;

      const hasCloudConfig = Boolean(resolvedSpreadsheetId && isValidAppsScriptUrl(resolvedWebhookUrl));

      const showSaveStatus = (status: NonNullable<typeof submitStatus>) => {
        isSubmittedRef.current = true;
        submittedOrderRef.current = finalOrderId;
        clearAllFields();
        setSubmitStatus(status);
      };

      if (!hasCloudConfig) {
        updateSpecificHistoryItem(finalOrderId, {
          syncStatus: 'saved_locally',
          syncOrderWritePending: false,
          lastModifiedLocally: Date.now()
        });
        showSaveStatus('local');
        return;
      }

      const payload = {
        action: 'update_order',
        oldOrderId: oldIdToSend || "",
        rowData: orderRow,
        sheetName: targetSheetEn, // Fallback for older script version
        sheetNameEn: targetSheetEn,
        sheetNameMs: targetSheetMs,
        spreadsheetId: resolvedSpreadsheetId
      };

      const retryLater = (status: 'queued' | 'failed') => {
        const queued = addToOfflineQueue(payload, resolvedWebhookUrl, finalOrderId);
        updateSpecificHistoryItem(finalOrderId, {
          syncStatus: status === 'queued' && queued ? 'queued' : 'failed',
          syncLastAttempt: Date.now()
        });
        return queued && status === 'queued' ? 'queued' : 'failed';
      };
      if (!navigator.onLine) {
        showSaveStatus(retryLater('queued'));
        return;
      }

      // The local copy is already saved, but Google Sheets has not confirmed the write.
      showSaveStatus('pending');
      const showResult = (status: NonNullable<typeof submitStatus>) => {
        if (submittedOrderRef.current === finalOrderId) setSubmitStatus(status);
      };

      // Perform background POST-only update_order mutation
      postToGoogleScript<{ status: string; message?: string; orderId?: string; isUpgraded?: boolean }>(
        resolvedWebhookUrl,
        payload
      )
        .then((resp) => {
          if (resp && resp.status === 'success') {
            const returnedId = String(resp.orderId || finalOrderId).trim();
            if (returnedId && returnedId !== finalOrderId) {
              setHistory(prev => {
                return deduplicateHistoryList(prev.map(item => {
                  const itemIdStr = String(item.id || '').trim();
                  const itemOrderIdStr = String(item.state?.orderId || '').trim();
                  if (
                    itemIdStr === finalOrderId ||
                    itemOrderIdStr === finalOrderId ||
                    candidateOldIds.includes(itemIdStr) ||
                    candidateOldIds.includes(itemOrderIdStr)
                  ) {
                    const mergedPrev = Array.from(
                      new Set([
                        ...(Array.isArray(item.state?.previousOrderIds) ? item.state.previousOrderIds : []),
                        ...previousOrderIds,
                        finalOrderId,
                        itemIdStr,
                        itemOrderIdStr,
                      ].map(v => String(v || '').trim()).filter(v => v && v !== returnedId))
                    ).slice(-20);
                    return {
                      ...item,
                      id: returnedId,
                      state: {
                        ...item.state,
                        orderId: returnedId,
                        historyId: returnedId,
                        ...(mergedPrev.length > 0 ? { previousOrderIds: mergedPrev } : {}),
                        syncStatus: 'synced',
                        syncOrderWritePending: false,
                        syncLastSuccess: Date.now(),
                        lastModifiedLocally: Date.now()
                      }
                    };
                  }
                  return item;
                }));
              });
            } else {
              updateSpecificHistoryItem(finalOrderId, {
                syncStatus: 'synced',
                syncOrderWritePending: false,
                syncLastSuccess: Date.now(),
                lastModifiedLocally: Date.now()
              });
            }
            showResult('synced');
          } else if (resp && resp.status === 'sent_unverified') {
            updateSpecificHistoryItem(finalOrderId, {
              syncStatus: 'sent_unverified',
              syncLastAttempt: Date.now(),
              lastModifiedLocally: Date.now()
            });
            showResult('unverified');
          } else {
            showResult(retryLater('failed'));
          }
        })
        .catch(() => {
          showResult(retryLater('failed'));
        });
      return;
      
    } catch (err: any) {
      console.error(err);
      let errMsg = err.message || 'Error occurred while saving';
      if (errMsg.includes('Failed to fetch')) {
        errMsg = 'Failed to fetch: You MUST deploy the Web App as "Execute as: Me" and "Who has access: Anyone". If it requires login, it will fail.';
      }
      setErrorMsg(errMsg);
      showToastMessage(appLanguage === 'ms' ? 'Ralat, sila semak mesej ralat' : 'Failed, please see logs');
    } finally {
      setIsSaving(false);
    }
  };

  const handleAutoFill = () => {
    let newName = name;
    let newOrder = order;
    let newBahasa = bahasa;
    let newTemplate = template;

    const properCase = (str: string) => {
      return str.trim().replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.substring(1).toLowerCase());
    };

    // 1. Extract Nama
    const nameMatch = info.match(/(?:Nama Penuh|Full Name):\s*(.*)/i);
    if (nameMatch && nameMatch[1].trim()) {
      newName = properCase(nameMatch[1]);
    }

    // 1.2 Extract Template / Design Info
    const templateMatch = info.match(/(?:Template|Pilihan Template|Template Info|Design):\s*(.*)/i);
    if (templateMatch && templateMatch[1].trim()) {
      newTemplate = templateMatch[1].trim().toUpperCase();
    }

    // 1.3 Extract Phone / WhatsApp Username
    const phoneRegex = /(?:No\.?\s*Telefon|Phone(?:\s*Number)?|WhatsApp|Tel|Hp|No\.?\s*Hp)\s*:\s*(.*)/i;
    const userRegex = /(?:Username|User\s*ID|Handle|IG|Telegram|TikTok|Shopee|Carousell)\s*:\s*(.*)/i;
    const combinedRegex = /(?:No\.?\s*Telefon\s*\/\s*Username|Phone(?:\s*Number)?\s*\/\s*Username)\s*:\s*(.*)/i;

    const combinedMatch = info.match(combinedRegex);
    const pMatch = info.match(phoneRegex);
    const uMatch = info.match(userRegex);

    const isPValid = pMatch && pMatch[1]?.trim() && !['-', '--', 'n/a', 'na', 'none', 'tiada', 'nil', 'null'].includes(pMatch[1].trim().toLowerCase());
    const isUValid = uMatch && uMatch[1]?.trim() && !['-', '--', 'n/a', 'na', 'none', 'tiada', 'nil', 'null'].includes(uMatch[1].trim().toLowerCase());

    let extractedPhoneVal = '';
    if (combinedMatch && combinedMatch[1]?.trim()) {
      extractedPhoneVal = combinedMatch[1].trim();
    } else if (isPValid && isUValid) {
      extractedPhoneVal = `${pMatch[1].trim()} (${uMatch[1].trim()})`;
    } else if (isPValid) {
      extractedPhoneVal = pMatch[1].trim();
    } else if (isUValid) {
      extractedPhoneVal = uMatch[1].trim();
    } else {
      const genericMatch = info.match(/(?:No\.?\s*Telefon(?:\s*\/\s*Username)?|Phone(?:\s*Number)?(?:\s*\/\s*Username)?|WhatsApp|Username):\s*(.*)/i);
      if (genericMatch && genericMatch[1]?.trim()) {
        extractedPhoneVal = genericMatch[1].trim();
      }
    }

    if (extractedPhoneVal) {
      const trimmedVal = extractedPhoneVal.trim();
      if (trimmedVal.startsWith('@')) {
        setPhone(trimmedVal);
      } else {
        const extractedPhone = formatPhoneUniversal(extractedPhoneVal);
        if (extractedPhone) {
          setPhone(extractedPhone);
        }
      }
    }

    // 2. Extract Order
    const uppercaseInfo = info.toUpperCase();
    if (
      uppercaseInfo.includes('MAKLUMAT PENGHANTAR') ||
      uppercaseInfo.includes('MAKLUMAT PENERIMA') ||
      uppercaseInfo.includes('JENIS / TUJUAN SURAT') ||
      uppercaseInfo.includes('TARIKH SURAT')
    ) {
      newOrder = 'Surat';
    } else if (uppercaseInfo.includes('BORANG RESUME')) {
      newOrder = 'Resume';
    }

    // 3. Extract Bahasa
    const bahasaMatch = info.match(/(?:Surat BM\/BI\?|Bahasa:|Language:)\s*(.*)/i);
    if (bahasaMatch && bahasaMatch[1]) {
      const val = bahasaMatch[1].toUpperCase();
      if (val.includes('2 BAHASA') || val.includes('DUA BAHASA') || val.includes('BOTH') || (val.includes('BM') && val.includes('BI'))) {
        newBahasa = '2 bahasa';
      } else if (val.includes('BM') || val.includes('MELAYU')) {
        newBahasa = 'Melayu';
      } else if (val.includes('BI') || val.includes('ENGLISH') || val.includes('INGGERIS')) {
        newBahasa = 'English';
      }
    }

    // 4. Extract Sumber (where the customer heard about us)
    const pastedSumber = parseSumberFromText(info);
    if (pastedSumber) setSumber(pastedSumber);

    setName(newName);
    setOrder(newOrder);
    setBahasa(newBahasa);
    setTemplate(newTemplate);
    showToastMessage(appLanguage === 'ms' ? 'Auto-isi terpakai!' : 'Auto-fill applied!');
  };

  if (submitStatus) {
    const ms = appLanguage === 'ms';
    const statusText = {
      pending: [ms ? 'Sedang dihantar…' : 'Sending…', ms ? 'Tempahan disimpan pada peranti. Menunggu pengesahan Google Sheet.' : 'Order saved on this device. Waiting for Google Sheets to confirm.'],
      synced: [ms ? 'Berjaya Dihantar!' : 'Successfully Submitted!', ms ? 'Google Sheet sudah mengesahkan tempahan ini.' : 'Google Sheets confirmed this order.'],
      local: [ms ? 'Disimpan pada Peranti' : 'Saved on This Device', ms ? 'Google Sheet belum disambungkan. Semak Tetapan Database di Sejarah.' : 'Google Sheets is not connected. Check Database Settings in History.'],
      queued: [ms ? 'Disimpan untuk Dihantar' : 'Queued to Sync', ms ? 'Tiada internet. Tempahan belum dihantar ke Google Sheet.' : 'You’re offline. The order has not been sent to Google Sheets yet.'],
      unverified: [ms ? 'Belum Disahkan' : 'Not Confirmed', ms ? 'Google Sheet belum mengesahkan tempahan ini. Semak Sejarah sebelum cuba lagi.' : 'Google Sheets hasn’t confirmed this order. Check History before trying again.'],
      failed: [ms ? 'Gagal Dihantar' : 'Could Not Send', ms ? 'Tempahan disimpan pada peranti. Cuba sync semula di Sejarah.' : 'The order is saved on this device. Retry sync in History.'],
    }[submitStatus];
    const Icon = submitStatus === 'synced' ? Check : submitStatus === 'pending' ? RefreshCcw : submitStatus === 'failed' ? AlertCircle : ClockIcon;
    return (
      <div className="flex min-h-[48vh] flex-col items-center justify-center gap-4 p-6 text-center">
        <div role="status" aria-live="polite" className="flex max-w-xs flex-col items-center gap-3">
          <Icon className={cn('size-11', submitStatus === 'synced' ? 'text-emerald-600' : submitStatus === 'pending' ? 'animate-spin text-primary' : 'text-amber-600')} />
          <h2 className="text-2xl font-black text-text">{statusText[0]}</h2>
          <p className="text-sm text-subtext">{statusText[1]}</p>
        </div>
        <button type="button" onClick={() => {
          changeTab('history');
          setHistoryDeliveryFilter('all');
          setHistoryPendingTimeFilter('all');
        }} className="min-h-11 rounded-xl bg-primary px-5 text-sm font-bold text-white">
          {ms ? 'Buka Tempahan' : 'Open Orders'}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col p-4 sm:p-5 pb-[calc(env(safe-area-inset-bottom)+6.5rem)]">
      <div className="mb-4">
        <div className="flex items-center justify-between mb-1.5 gap-2">
          <h2 className="text-xl font-black text-text tracking-tighter">
            {appLanguage === 'ms' ? 'Maklumat Pelanggan' : 'Customer Info'}
          </h2>
          <div className="flex items-center gap-1.5 shrink-0">
            {isEditingExistingOrder && (
              <button
                type="button"
                onClick={handleSaveInfo}
                disabled={isSaving || isDeleting}
                aria-label={appLanguage === 'ms' ? 'Simpan' : 'Save'}
                title={appLanguage === 'ms' ? 'Simpan perubahan' : 'Save changes'}
                className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-bold shadow-sm disabled:opacity-60 active:scale-95 transition-all cursor-pointer"
              >
                {isSaving ? (
                  <RefreshCcw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>{appLanguage === 'ms' ? 'Simpan' : 'Save'}</span>
              </button>
            )}
            {canDeleteOrder && (
              <button
                type="button"
                onClick={openDeleteConfirm}
                disabled={isSaving || isDeleting}
                aria-label={deleteOrderLabel}
                title={deleteOrderLabel}
                className="rounded-full p-2.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50 active:scale-95 transition-all cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
        <p className="text-subtext text-xs">
          {appLanguage === 'ms' 
            ? 'Simpan maklumat pelanggan untuk rujukan masa depan.' 
            : 'Save customer info for future reference.'}
        </p>
      </div>

      <div className="space-y-3.5">
        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2 p-3 bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 rounded-xl text-xs font-semibold border border-red-200 dark:border-red-900/50 whitespace-pre-wrap animate-fade-in"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}
        {showResumeBanner && (
          <div className="bg-amber-50 dark:bg-amber-950/20 text-amber-950 dark:text-amber-200 border border-amber-200/50 dark:border-amber-800/20 rounded-2xl p-4 shadow-sm flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between animate-fade-in mb-2">
            <div className="flex gap-2.5 items-start">
              <AlertCircle className="w-5.5 h-5.5 text-amber-500 shrink-0 mt-0.5 sm:mt-0" />
              <div>
                <p className="text-xs font-black tracking-tight leading-none mb-1">
                  {appLanguage === 'ms' ? 'Kemajuan Tidak Disimpan Dikesan' : 'Unsaved Progress Detected'}
                </p>
                <p className="text-[11px] text-amber-800/95 dark:text-amber-300/80 leading-snug">
                  {appLanguage === 'ms' 
                    ? 'Anda mempunyai data borang yang tidak disimpan dari sesi lepas.' 
                    : 'You have unsaved form data from your previous session.'}
                </p>
              </div>
            </div>
            <div className="flex gap-2 w-full sm:w-auto shrink-0 pt-0.5 sm:pt-0">
              <button
                type="button"
                onClick={handleResumeProgress}
                className="flex-1 sm:flex-none px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-xs active:scale-95 transition-all shadow-sm"
              >
                {appLanguage === 'ms' ? 'Pulihkan' : 'Resume'}
              </button>
              <button
                type="button"
                onClick={handleDismissProgress}
                className="flex-1 sm:flex-none px-3 py-1.5 rounded-xl bg-white dark:bg-gray-800 border border-amber-200/40 dark:border-amber-800/30 hover:bg-amber-100/30 text-amber-900 dark:text-amber-200 font-bold text-xs transition-colors"
              >
                {appLanguage === 'ms' ? 'Padam' : 'Discard'}
              </button>
            </div>
          </div>
        )}

        {orderId && (
          <div className="flex items-center space-x-2 ml-1">
            <span className="text-[10px] font-bold text-subtext uppercase tracking-widest whitespace-nowrap">Order ID</span>
            <span className="text-[10px] font-mono text-text bg-gray-100 dark:bg-gray-800 px-1.5 py-0.5 rounded cursor-default border border-gray-200 dark:border-gray-700 select-all">{orderId}</span>
          </div>
        )}

        <div className="space-y-1">
          <label className="text-xs font-black text-gray-400 ml-1 uppercase tracking-widest">
            {appLanguage === 'ms' ? 'Nama Pelanggan' : 'Customer Name'}
          </label>
          <input 
            id="order-name"
            type="text" 
            value={name}
            onChange={(e) => {
              const val = e.target.value;
              // Capitalize first letter of each word in real-time as they type
              const properVal = val.replace(/(^|\s)\S/g, (match) => match.toUpperCase());
              setName(properVal);
              if (errorMsg) setErrorMsg('');
            }}
            onBlur={() => setName(name.trim().replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.substring(1).toLowerCase()))}
            placeholder={appLanguage === 'ms' ? 'Cth: Ali bin Abu' : 'E.g. John Doe'}
             className={cn(
               "w-full h-[46px] bg-surface rounded-xl px-4 font-bold text-text border outline-none transition-all placeholder:text-gray-300 text-sm",
               hasSubmittedAttempt && !name.trim()
                 ? "border-rose-500 bg-rose-50/50 dark:bg-rose-950/20 ring-2 ring-rose-500/20"
                 : "border-gray-100/50 focus:border-primary/50 focus:ring-2 ring-primary/10"
             )}
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-black text-gray-400 ml-1 uppercase tracking-widest">
            {appLanguage === 'ms' ? 'No. Telefon / Username' : 'Phone / Username'}
          </label>
          <input 
            id="order-phone"
            type="text" 
            value={phone}
            onChange={(e) => {
              setPhone(autoPrefixUsernameAt(e.target.value));
              if (errorMsg) setErrorMsg('');
            }}
            onBlur={() => setPhone(formatPhoneUniversal(phone))}
            placeholder={appLanguage === 'ms' ? '01X-XXX XXXX atau @username' : '01X-XXX XXXX or @username'}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
             className={cn(
               "w-full h-[46px] bg-surface rounded-xl px-4 font-bold text-text border outline-none transition-all placeholder:text-gray-300 text-sm",
               hasSubmittedAttempt && !phone.trim()
                 ? "border-rose-500 bg-rose-50/50 dark:bg-rose-950/20 ring-2 ring-rose-500/20"
                 : "border-gray-100/50 focus:border-primary/50 focus:ring-2 ring-primary/10"
             )}
          />
        </div>

        {matchingPastOrders.length > 0 && (
          <div className="bg-primary/5 dark:bg-primary/10 border border-primary/20 rounded-2xl p-3.5 space-y-2 animate-fade-in">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
                  <History className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs font-black text-text tracking-tight">
                    {appLanguage === 'ms' ? 'Pelanggan Berulang Dikesan!' : 'Repeat Customer Detected!'}
                  </p>
                  <p className="text-[11px] font-bold text-subtext">
                    {appLanguage === 'ms' 
                      ? `${matchingPastOrders.length} pesanan terdahulu dijumpai.` 
                      : `${matchingPastOrders.length} past order(s) found.`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowRepeatHistory(!showRepeatHistory)}
                className="px-3 py-1 rounded-xl bg-primary text-white font-black text-xs shadow-sm active:scale-95 transition-all"
              >
                {showRepeatHistory ? (appLanguage === 'ms' ? 'Tutup' : 'Hide') : (appLanguage === 'ms' ? 'Lihat Sejarah' : 'View History')}
              </button>
            </div>

            {showRepeatHistory && (
              <div className="pt-2 space-y-2 border-t border-primary/10 max-h-56 overflow-y-auto">
                {matchingPastOrders.map((pastItem, idx) => {
                  const pState = pastItem.state || {};
                  const pDate = pState.customerDue || (pastItem.timestamp ? new Date(pastItem.timestamp).toLocaleDateString() : '-');
                  const pPrice = pState.price !== undefined ? `RM${Number(pState.price).toFixed(2)}` : '';
                  const pOrder = pState.customerOrder || pState.mainType || 'Resume';
                  const pDelivered = pState.isDelivered;
                  return (
                    <div key={idx} className="bg-surface p-2.5 rounded-xl border border-gray-100 dark:border-zinc-800 flex items-center justify-between text-xs">
                      <div className="space-y-0.5 pr-2">
                        <div className="flex items-center gap-2">
                          <span className="font-black text-text">{pOrder}</span>
                          {pPrice && <span className="font-bold text-emerald-600 dark:text-emerald-400">{pPrice}</span>}
                        </div>
                        <p className="text-[10px] text-subtext font-medium">
                          {appLanguage === 'ms' ? 'Due:' : 'Due:'} {pDate} • {pState.template || '-'}
                        </p>
                      </div>
                      <span className={cn(
                        "px-2 py-0.5 rounded-lg text-[10px] font-black shrink-0",
                        pDelivered 
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300"
                          : "bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300"
                      )}>
                        {pDelivered ? (appLanguage === 'ms' ? 'Selesai' : 'Delivered') : (appLanguage === 'ms' ? 'Belum' : 'Pending')}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="space-y-1">
          <label className="text-xs font-black text-gray-400 ml-1 uppercase tracking-widest">Order</label>
          <div className="relative">
            <select 
              value={order}
              onChange={(e) => {
                const nextOrder = e.target.value;
                setOrder(nextOrder);
                const nextJenis = nextOrder !== 'Resume' && jenis === RESUME_BUDGET_LABEL ? 'Tak Urgent' : jenis;
                if (nextJenis !== jenis) setJenis(nextJenis);
                if (nextJenis && !dueManual) applySuggestedDue(nextJenis, nextOrder);
              }}
              className="w-full h-[46px] bg-surface text-text rounded-xl px-4 font-bold border border-gray-100/50 outline-none focus:border-primary/50 focus:ring-2 ring-primary/10 transition-all appearance-none text-sm" 
            >
              <option value="Resume">Resume</option>
              <option value="Surat">Surat</option>
              <option value="Edit PDF">Edit PDF</option>
              <option value="Lain2">Lain2</option>
              <option value="Edit Resume">Edit Resume</option>
              <option value=""></option>
            </select>
            <div className="absolute top-0 right-4 h-full flex items-center pointer-events-none">
              <svg className="w-4 h-4 text-subtext" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7"></path></svg>
            </div>
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-black text-gray-400 ml-1 uppercase tracking-widest">
            {appLanguage === 'ms' ? 'Harga (RM)' : 'Price (RM)'} <span className="text-rose-500">*</span>
          </label>
          <input 
            id="order-price"
            type="number"
            step="0.01"
            min="0"
            required
            value={price}
            onChange={(e) => {
              setPrice(e.target.value);
              if (errorMsg) setErrorMsg('');
            }}
            placeholder={appLanguage === 'ms' ? 'Contoh: 30.00' : 'Example: 30.00'}
            className={cn(
              "w-full h-[46px] bg-surface rounded-xl px-4 font-bold text-text border outline-none transition-all placeholder:text-gray-300 text-sm",
              hasSubmittedAttempt && (!String(price || '').trim() || Number.isNaN(Number(price)) || Number(price) < 0)
                ? "border-rose-500 bg-rose-50/50 dark:bg-rose-950/20 ring-2 ring-rose-500/20"
                : "border-gray-100/50 focus:border-primary/50 focus:ring-2 ring-primary/10"
            )}
          />
          {suggestedLetterPrice !== undefined && Number(price) !== suggestedLetterPrice && (
            <button type="button" onClick={() => setPrice(String(suggestedLetterPrice))} className="min-h-11 px-2 text-sm font-semibold text-primary underline">
              {appLanguage === 'ms' ? 'Surat rasmi, 1 muka surat' : 'Official letter, 1 page'}: RM{suggestedLetterPrice}
            </button>
          )}
          {suggestedResumePrice !== undefined && Number(price) !== suggestedResumePrice && (
            <button type="button" onClick={() => setPrice(String(suggestedResumePrice))} className="min-h-11 px-2 text-sm font-semibold text-primary underline">
              {appLanguage === 'ms' ? 'Guna harga pakej' : 'Use package price'}: RM{suggestedResumePrice}
            </button>
          )}
          <div className="grid grid-cols-6 gap-1 pt-1.5">
            {[5, 10, 15, 20, 25, 30].map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => setPrice(String(val))}
                className={cn(
                  "py-1.5 px-1 rounded-lg text-xs font-black border transition-all active:scale-95",
                  Number(price) === val
                    ? "bg-primary text-white border-primary shadow-sm"
                    : "bg-surface text-subtext border-gray-100/80 hover:border-primary/40 hover:text-text"
                )}
              >
                RM{val}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-black text-gray-400 ml-1 uppercase tracking-widest">Template</label>
          <input 
            type="text" 
            value={template}
            onChange={(e) => setTemplate(e.target.value.toUpperCase())}
            onBlur={() => setTemplate(template.trim().toUpperCase())}
            className="w-full h-[46px] bg-surface rounded-xl px-4 font-bold text-text border border-gray-100/50 outline-none focus:border-primary/50 focus:ring-2 ring-primary/10 transition-all text-sm" 
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-black text-gray-400 ml-1 uppercase tracking-widest">Bahasa</label>
          <div className="relative">
            <select 
              value={bahasa}
              onChange={(e) => setBahasa(e.target.value)}
              className="w-full h-[46px] bg-surface text-text rounded-xl px-4 font-bold border border-gray-100/50 outline-none focus:border-primary/50 focus:ring-2 ring-primary/10 transition-all appearance-none text-sm" 
            >
              <option value="Melayu">Melayu</option>
              <option value="English">English</option>
              <option value="2 bahasa">2 bahasa</option>
              <option value=""></option>
            </select>
            <div className="absolute top-0 right-4 h-full flex items-center pointer-events-none">
              <svg className="w-4 h-4 text-subtext" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7"></path></svg>
            </div>
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="order-sumber" className="text-xs font-black text-gray-400 ml-1 uppercase tracking-widest">Sumber</label>
          <div className="relative">
            <select
              id="order-sumber"
              value={sumber}
              onChange={(e) => setSumber(e.target.value)}
              className="w-full h-[46px] bg-surface text-text rounded-xl px-4 font-bold border border-gray-100/50 outline-none focus:border-primary/50 focus:ring-2 ring-primary/10 transition-all appearance-none text-sm"
            >
              <option value="">{appLanguage === 'ms' ? 'Tidak pasti' : 'Not sure'}</option>
              {SUMBER_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
              {sumber && !(SUMBER_OPTIONS as readonly string[]).includes(sumber) && <option value={sumber}>{sumber}</option>}
            </select>
            <div className="absolute top-0 right-4 h-full flex items-center pointer-events-none">
              <svg className="w-4 h-4 text-subtext" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7"></path></svg>
            </div>
          </div>
        </div>

        <div className="space-y-1.5 col-span-full" ref={addOnRef}>
          <label className="text-xs font-black text-gray-400 ml-1 uppercase tracking-widest">{appLanguage === 'ms' ? 'Add On (Boleh Pilih Lebih Dari 1)' : 'Add On (Select Multiple)'}</label>
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsAddOnOpen(!isAddOnOpen)}
              className="w-full h-[46px] bg-surface text-text rounded-xl px-4 font-bold border border-gray-100/50 outline-none focus:border-primary/50 focus:ring-2 ring-primary/10 transition-all flex items-center justify-between text-sm text-left"
            >
              <span className="truncate pr-4 text-gray-500 font-semibold">
                {appLanguage === 'ms' ? 'Pilih Add On...' : 'Select Add On...'}
              </span>
              <ChevronDown className={cn("w-4 h-4 text-subtext transition-transform shrink-0", isAddOnOpen && "rotate-180")} />
            </button>
            {isAddOnOpen && (
              <div className="absolute z-10 w-full mt-2 bg-white dark:bg-[#1C1C1E] border border-gray-100 dark:border-gray-800 rounded-2xl shadow-xl max-h-60 overflow-y-auto p-2 animate-fade-in-up">
                {[
                  'Editable softcopy BI',
                  'Editable softcopy BM',
                  'ATS',
                  'Cover Letter BI',
                  'Cover Letter BM',
                  'Resign Letter',
                  'Fail',
                  'Nota Temuduga',
                  'Pakej Temuduga Kerajaan'
                ].map((option) => {
                  const selectedAddons = addOn ? addOn.split(',').map(s => s.trim()).filter(Boolean) : [];
                  const isSelected = selectedAddons.some(item => item.toLowerCase() === option.toLowerCase());
                  return (
                    <button
                      key={option}
                      type="button"
                      onClick={() => {
                        let nextAddons;
                        if (isSelected) {
                          nextAddons = selectedAddons.filter(item => item.toLowerCase() !== option.toLowerCase());
                        } else {
                          nextAddons = [...selectedAddons, option];
                        }
                        setAddOn(nextAddons.join(', '));
                      }}
                      className={`w-full flex items-center justify-between p-2.5 rounded-xl text-left transition-all hover:bg-gray-50 dark:hover:bg-zinc-800/50 cursor-pointer ${
                        isSelected ? 'text-primary font-bold' : 'text-text font-semibold'
                      }`}
                    >
                      <span className="text-xs">{option}</span>
                      <div className={`w-4 h-4 rounded flex items-center justify-center border transition-all shrink-0 ${
                        isSelected 
                          ? 'bg-primary border-primary text-white' 
                          : 'border-gray-300 dark:border-gray-700 bg-white dark:bg-zinc-900'
                      }`}>
                        {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div className="pt-0.5">
            <input 
              type="text"
              value={addOn}
              onChange={(e) => setAddOn(e.target.value)}
              placeholder={appLanguage === 'ms' ? 'Pilihan terpilih (boleh taip atau edit secara manual di sini)...' : 'Selected options (type or edit manually here)...'}
              className="w-full h-[40px] bg-surface rounded-xl px-4 font-bold text-text border border-gray-100/50 outline-none focus:border-primary/50 focus:ring-2 ring-primary/10 transition-all text-xs placeholder:text-gray-300 placeholder:font-semibold" 
            />
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="order-urgency" className="text-xs font-black text-gray-400 ml-1 uppercase tracking-widest">
            {appLanguage === 'ms' ? 'Tahap Urgensi' : 'Urgency Level'}
          </label>
          <div className="relative">
            {(() => {
              let selectColorClass = "border-gray-100/50";
              const v = (jenis || '').toLowerCase();
              if (v === 'resume bajet') {
                selectColorClass = "border-violet-600 focus:border-violet-600 focus:ring-violet-500/20 text-violet-700 dark:text-violet-300 font-black bg-violet-500/5 dark:bg-violet-500/10 ml-0";
              } else if (v.includes('super')) {
                selectColorClass = "border-super focus:border-super focus:ring-super/20 text-super font-black bg-super/5 dark:bg-super/10 ml-0";
              } else if (v.includes('semi')) {
                selectColorClass = "border-semi focus:border-semi focus:ring-semi/20 text-semi font-black bg-semi/5 dark:bg-semi/10 ml-0";
              } else if (v.includes('urgent')) {
                selectColorClass = "border-urgent focus:border-urgent focus:ring-urgent/20 text-urgent font-black bg-urgent/5 dark:bg-urgent/10 ml-0";
              } else if (v.includes('tak') || v.includes('normal') || v.includes('not') || v.includes('tidak')) {
                selectColorClass = "border-noturgent focus:border-noturgent focus:ring-noturgent/20 text-noturgent font-black bg-noturgent/5 dark:bg-noturgent/10 ml-0";
              }
              return (
                <select 
                  id="order-urgency"
                  value={jenis}
                  required
                  onChange={(e) => {
                    setJenis(e.target.value);
                    setErrorMsg('');
                    if (!dueManual) applySuggestedDue(e.target.value);
                  }}
                  className={cn(
                    "w-full h-[46px] bg-surface text-text rounded-xl px-4 font-bold border outline-none focus:ring-2 transition-all appearance-none text-sm",
                    selectColorClass
                  )} 
                >
                  <option value="" disabled>{appLanguage === 'ms' ? 'Pilih tahap urgensi' : 'Select an urgency level'}</option>
                  {order === 'Resume' && <option value={RESUME_BUDGET_LABEL}>{RESUME_BUDGET_LABEL} · {appLanguage === 'ms' ? '7 hari' : '7 days'}</option>}
                  <option className="text-text font-normal bg-surface" value="Tak Urgent">{appLanguage === 'ms' ? 'Tak Urgent' : 'Not Urgent'}</option>
                  <option className="text-text font-normal bg-surface" value="Semi Urgent">Semi Urgent</option>
                  <option className="text-text font-normal bg-surface" value="Urgent">Urgent</option>
                  <option className="text-text font-normal bg-surface" value="Super Urgent">Super Urgent</option>
                </select>
              );
            })()}
            <div className="absolute top-0 right-4 h-full flex items-center pointer-events-none">
              <svg className="w-4 h-4 text-subtext" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7"></path></svg>
            </div>
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <label htmlFor="order-due" className="text-xs font-black text-gray-400 ml-1 uppercase tracking-widest">Due</label>
            {dueManual && jenis && (
              <button
                type="button"
                className="text-xs font-bold text-primary"
                onClick={() => {
                  dueStartRef.current = Date.now();
                  setDueManual(false);
                  applySuggestedDue(jenis);
                }}
              >
                {appLanguage === 'ms' ? 'Kira dari sekarang' : 'Recalculate from now'}
              </button>
            )}
          </div>
          <div className="relative">
            <input 
              type="text" 
              id="order-due"
              value={due}
              onChange={(e) => {
                setDue(e.target.value);
                setDueManual(Boolean(e.target.value.trim()));
                setDueClockShifted(false);
              }}
              placeholder={appLanguage === 'ms' ? 'HH/BB/TTTT (Contoh: 25/12/2024)' : 'DD/MM/YYYY (Example: 25/12/2024)'}
              className={cn(
                "w-full h-[46px] bg-surface rounded-xl px-4 font-bold text-text border outline-none focus:ring-2 transition-all text-sm",
                state.isDueInvalid ? "border-amber-400 bg-amber-50/10 ring-amber-400/10 focus:border-amber-500 placeholder:text-amber-300" : "border-gray-100/50 focus:border-primary/50 focus:ring-primary/10"
              )} 
            />
            {state.isDueInvalid && (
              <div className="flex items-center mt-1.5 ml-1 text-[10px] font-black text-amber-600 uppercase tracking-tight">
                <AlertCircle className="w-3.5 h-3.5 mr-1" />
                {appLanguage === 'ms' ? 'Format Tarikh Tidak Sah / Kosong dari Sheets' : 'Invalid Date Format / Empty from Sheets'}
              </div>
            )}
            {dueClockShifted && !dueManual && (
              <p className="mt-1.5 ml-1 text-xs font-semibold text-subtext">
                {appLanguage === 'ms'
                  ? 'Di luar waktu operasi (9 pagi hingga 9 malam), jadi masa dikira dari 9 pagi.'
                  : 'Outside working hours (9 AM to 9 PM), so the time counts from 9 AM.'}
              </p>
            )}
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-black text-gray-400 ml-1 uppercase tracking-widest">
            {appLanguage === 'ms' ? 'Link (Asingkan dengan enter/koma untuk lebih 1 link)' : 'Links (Separate multiple links with enter/comma)'}
          </label>
          
          <div className="relative">
            <textarea 
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="https://example1.com&#10;https://example2.com"
              className="w-full min-h-[68px] py-2 bg-surface rounded-xl px-4 font-bold text-text border border-gray-100/50 outline-none focus:border-primary/50 focus:ring-2 ring-primary/10 transition-all text-sm sm:text-sm resize-none" 
            />
          </div>
          
          {/* Display multiple parsed links as clickable pills under the field */}
          {(() => {
            const parsedLinks = link.split(/[\n,;\s]+/).map(l => l.trim()).filter(l => l.startsWith('http://') || l.startsWith('https://') || l.includes('.com') || l.includes('docs.google.com') || l.includes('drive.google.com'));
            if (parsedLinks.length > 0) {
              return (
                <div className="mt-1.5 flex flex-wrap gap-1.5 p-1.5 bg-gray-50/50 rounded-xl border border-gray-100/30">
                  {parsedLinks.map((pLink, idx) => {
                    let label = `Link ${idx + 1}`;
                    try {
                      const url = new URL(pLink.startsWith('http') ? pLink : `https://${pLink}`);
                      if (url.hostname.includes('docs.google.com')) {
                        label = `Google Doc ${idx + 1}`;
                      } else if (url.hostname.includes('drive.google.com')) {
                        label = `Google Drive ${idx + 1}`;
                      } else if (url.hostname.includes('canva.com')) {
                        label = `Canva ${idx + 1}`;
                      } else {
                        label = `${url.hostname.replace('www.', '')} [${idx + 1}]`;
                      }
                    } catch (e) {
                      // ignore
                    }
                    return (
                      <a 
                        key={idx}
                        href={pLink.startsWith('http') ? pLink : `https://${pLink}`}
                        target="_blank" 
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-50/70 border border-blue-100/60 hover:bg-blue-100 text-blue-600 rounded-lg text-[11px] font-black tracking-normal transition-colors cursor-pointer select-none"
                      >
                        <ExternalLink className="w-3 h-3 text-blue-500" />
                        <span className="truncate max-w-[140px]">{label}</span>
                      </a>
                    );
                  })}
                </div>
              );
            }
            return null;
          })()}
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between ml-1 mb-1">
            <label className="text-xs font-black text-gray-400 uppercase tracking-widest">
              {appLanguage === 'ms' ? 'Maklumat Pelanggan' : 'Customer Information'}
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={clearAllFields}
                className="text-[10px] font-bold text-red-600 bg-red-50 px-2 py-0.5 rounded-lg hover:bg-red-100 transition-colors active:scale-95"
              >
                {appLanguage === 'ms' ? 'Kosongkan Fields' : 'Clear Fields'}
              </button>
              <button
                type="button"
                onClick={handleAutoFill}
                className="text-[10px] font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-lg hover:bg-blue-100 transition-colors active:scale-95"
              >
                {appLanguage === 'ms' ? 'Auto-isi' : 'Auto-fill'}
              </button>
            </div>
          </div>
          <textarea 
            value={info}
            onChange={(e) => setInfo(e.target.value)}
            rows={8}
            placeholder={appLanguage === 'ms' ? 'Salin dan tampal maklumat pelanggan/resume di sini...' : 'Copy and paste customer/resume details here...'}
            className="w-full bg-surface rounded-xl p-3 font-medium text-text border border-gray-100/50 outline-none focus:border-primary/50 focus:ring-2 ring-primary/10 transition-all placeholder:text-gray-300 text-sm resize-y min-h-[10rem]" 
          />
        </div>

        {errorMsg && (
          <div className="p-3 bg-red-50 text-red-600 rounded-lg text-xs font-medium border border-red-100 whitespace-pre-wrap">
            {errorMsg}
          </div>
        )}

        <div className="pt-2 space-y-2">
          <button
            onClick={handleSaveDraft}
            className="w-full h-[48px] bg-white dark:bg-gray-800 text-blue-600 border-2 border-blue-600/20 font-bold text-sm rounded-2xl flex items-center justify-center space-x-2 active:scale-[0.98] transition-all hover:bg-blue-50 dark:hover:bg-blue-900/10"
          >
            <RefreshCcw className="w-4 h-4" />
            <span>{appLanguage === 'ms' ? 'Simpan Sebagai Draf' : 'Save as Draft'}</span>
          </button>

          <button
            onClick={handleSaveInfo}
            disabled={isSaving || isDeleting}
            className="w-full h-[58px] bg-blue-600 hover:bg-blue-700 text-white font-black text-base sm:text-base rounded-2xl flex items-center justify-center space-x-2 active:scale-[0.98] transition-all disabled:opacity-70 shadow-md shadow-blue-500/10"
          >
            {isSaving ? (
              <RefreshCcw className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <span>{appLanguage === 'ms' ? 'Hantar Ke Google Sheet' : 'Save To Google Sheet'}</span>
                <Save className="w-4 h-4 ml-1" />
              </>
            )}
          </button>

          {canDeleteOrder && (
            <button
              type="button"
              onClick={openDeleteConfirm}
              disabled={isSaving || isDeleting}
              className="w-full h-[46px] bg-red-50/70 dark:bg-red-950/20 text-red-600 dark:text-red-400 border border-red-200/70 dark:border-red-900/40 font-bold text-sm rounded-2xl flex items-center justify-center space-x-2 active:scale-[0.98] transition-all hover:bg-red-100/80 dark:hover:bg-red-950/40 disabled:opacity-60"
            >
              <Trash2 className="w-4 h-4" />
              <span>{deleteOrderLabel}</span>
            </button>
          )}
        </div>
      </div>

      {showDeleteConfirm && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[1000] bg-black/45 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in"
          onClick={() => !isDeleting && setShowDeleteConfirm(false)}
        >
          <div
            className="bg-surface border border-gray-100 dark:border-zinc-800 rounded-3xl p-5 max-w-sm w-full shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-red-100 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-black text-text tracking-tight">
                  {appLanguage === 'ms' ? 'Padam Tempahan?' : 'Delete Order?'}
                </h3>
                <p className="text-xs text-subtext leading-relaxed">
                  {localOnly
                    ? (appLanguage === 'ms'
                        ? 'Salinan pada peranti ini akan dipadam secara kekal. Google Sheet tidak akan diubah.'
                        : 'This permanently removes the copy on this device. Google Sheets will not be changed.')
                    : hasCloudRecord
                    ? (appLanguage === 'ms'
                        ? 'Adakah anda pasti mahu memadam tempahan ini? Rekod Google Sheet juga akan dipadamkan.'
                        : 'Are you sure you want to delete this order? Its Google Sheet record will also be removed.')
                    : (appLanguage === 'ms'
                        ? 'Adakah anda pasti mahu memadam tempahan ini daripada borang?'
                        : 'Are you sure you want to delete this order from the form?')}
                </p>
              </div>
            </div>
            {deleteModalError && (
              <div className="p-3 bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 rounded-xl text-xs font-medium border border-red-200/70 dark:border-red-900/40 space-y-2">
                <p>{deleteModalError}</p>
                {!localOnly && <button
                  type="button"
                  onClick={() => handleDeleteOrder(true)}
                  disabled={isDeleting}
                  className="w-full h-9 rounded-lg bg-white dark:bg-zinc-900 border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 font-bold text-xs hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors disabled:opacity-50"
                >
                  {appLanguage === 'ms' ? 'Padam Dari App Sahaja' : 'Delete From App Only'}
                </button>}
              </div>
            )}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                disabled={isDeleting}
                className="flex-1 h-11 rounded-xl bg-gray-100 dark:bg-zinc-800 text-text font-bold text-xs hover:bg-gray-200 dark:hover:bg-zinc-700 transition-colors disabled:opacity-50"
              >
                {appLanguage === 'ms' ? 'Batal' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => handleDeleteOrder(false)}
                disabled={isDeleting}
                className="flex-1 h-11 rounded-xl bg-red-600 hover:bg-red-700 text-white font-black text-xs flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
              >
                {isDeleting ? (
                  <RefreshCcw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>{appLanguage === 'ms' ? 'Ya, Padam' : 'Yes, Delete'}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      <Toast show={showToast} message={toastMsg} />
      {showSetup && <SetupHelper onClose={() => setShowSetup(false)} appLanguage={appLanguage} />}
    </div>
  );
}
