import React, { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { format, parseISO, differenceInCalendarDays, addDays } from 'date-fns';
import { 
  Receipt, 
  Bike, 
  Car, 
  Bus, 
  Plane,
  Hotel,
  Utensils,
  Shirt,
  Coins,
  Plus, 
  Eye, 
  Upload, 
  Loader2, 
  IndianRupee, 
  Clock, 
  CheckCircle2, 
  XCircle, 
  Calendar, 
  MapPin, 
  FileText, 
  AlertCircle,
  CreditCard,
  Trash2,
  ExternalLink,
  ChevronRight,
  Info,
  Paperclip,
  ArrowLeft,
  FolderPlus,
  Tag,
  Pencil,
  History,
  Lock,
  Send,
  Hash,
  Building2,
  Layers
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { resolveCurrentEmployee, getCachedEmployee, getCachedBusinessName } from '@/lib/employee-utils';
import {
  type ClaimReceiptItem,
  collectClaimReceipts,
  collectOutstationTripReceipts,
  extractReceiptUrls,
  getReceiptDisplayName,
  isPdfReceiptUrl,
  slugifyReceiptPrefix,
} from '@/lib/expense-receipts';
import { ReceiptViewerDialog, InlineReceiptStrip } from '@/components/expenses/ReceiptViewerDialog';

export interface ActivityHistoryItem {
  at: string;
  actor: string;
  role: 'employee' | 'hr' | 'system';
  action: string;
  details?: string;
}

export interface CustomOutstationItem {
  id: string;
  name: string;
  description: string;
  amount: string;
  files: File[];
  existingReceiptUrls: string[];
}

export interface ExpenseRecord {
  id: string;
  org_id: string;
  employee_id: string;
  claim_number?: string | null;
  category_name: string;
  expense_type: string; // 'travel_km' (local) | 'outstation' | 'manual'
  expense_date: string;
  amount: number;
  approved_amount?: number;
  vehicle_type?: string;
  distance_km?: number;
  rate_per_km?: number;
  travel_from?: string;
  travel_to?: string;
  trip_start_date?: string;
  trip_end_date?: string;
  outstation_details?: any;
  description?: string;
  merchant_name?: string;
  invoice_number?: string;
  receipt_url?: string;
  status: 'draft' | 'submitted' | 'approved' | 'rejected' | 'paid';
  rejection_reason?: string;
  reviewed_at?: string;
  paid_at?: string;
  payment_method?: string;
  payment_ref_no?: string;
  activity_history?: ActivityHistoryItem[];
  entries?: any[];
  created_at: string;
  updated_at?: string;
}

export default function ExpensesPage({ session }: { session: any }) {
  const navigate = useNavigate();
  const location = useLocation();

  const handleBack = () => {
    if (location.state?.fromManage) {
      navigate(-1);
      setTimeout(() => {
        window.dispatchEvent(new Event('open-mobile-menu'));
      }, 50);
    } else if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/dashboard');
    }
  };

  const [employee, setEmployee] = useState<any>(() => getCachedEmployee());
  const [businessName, setBusinessName] = useState<string>(() => getCachedBusinessName() || "AassayBiz");
  const [loading, setLoading] = useState(true);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [vehicleRates, setVehicleRates] = useState<Record<string, number>>({
    bike: 3.50,
    car: 8.00,
    auto: 5.00,
  });
  const [advanceAllotment, setAdvanceAllotment] = useState<{
    allotted_amount: number;
    remaining_balance: number;
    threshold_amount: number;
  } | null>(null);

  // Filters
  const [selectedMonth, setSelectedMonth] = useState(() => format(new Date(), 'yyyy-MM'));
  const [statusFilter, setStatusFilter] = useState('all');

  // New / Edit Claim Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(null);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [targetCardForAddon, setTargetCardForAddon] = useState<ExpenseRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitMonthDialogOpen, setSubmitMonthDialogOpen] = useState(false);
  const [submittingMonth, setSubmittingMonth] = useState(false);
  
  // Claim Type: null (Step 1 choose) | 'local' | 'outstation' | 'others'
  const [claimType, setClaimType] = useState<'local' | 'outstation' | 'others' | null>(null);

  // ================= Form Fields - OTHERS (Multiple Entries) =================
  interface OtherExpenseDraft {
    id: string;
    title: string;
    date: string;
    amount: string;
    description: string;
    files: File[];
    existingReceiptUrls: string[];
  }
  const createEmptyOtherEntry = (): OtherExpenseDraft => ({
    id: `oth_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: '',
    date: format(new Date(), 'yyyy-MM-dd'),
    amount: '',
    description: '',
    files: [],
    existingReceiptUrls: [],
  });
  const [othersEntries, setOthersEntries] = useState<OtherExpenseDraft[]>(() => [createEmptyOtherEntry()]);
  const addOtherEntry = () => setOthersEntries((prev) => [...prev, createEmptyOtherEntry()]);
  const updateOtherEntry = (id: string, patch: Partial<OtherExpenseDraft>) => {
    setOthersEntries((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };
  const removeOtherEntry = (id: string) => {
    setOthersEntries((prev) => (prev.length > 1 ? prev.filter((item) => item.id !== id) : prev));
  };
  const calculatedOthersTotal = Math.round(
    othersEntries.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0) * 100
  ) / 100;

  // ================= Form Fields - LOCAL =================
  const [localVehicle, setLocalVehicle] = useState<'bike' | 'car' | 'auto'>('bike');
  const [localDate, setLocalDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [localFrom, setLocalFrom] = useState('');
  const [localTo, setLocalTo] = useState('');
  const [localKM, setLocalKM] = useState<string>('');
  const [localFare, setLocalFare] = useState<string>('');
  const [localTransportMode, setLocalTransportMode] = useState<string>('Cab');
  const [localTransportModeOther, setLocalTransportModeOther] = useState<string>('');
  const [localPurpose, setLocalPurpose] = useState('');
  const [localReceiptFiles, setLocalReceiptFiles] = useState<File[]>([]);
  const [existingLocalReceiptUrls, setExistingLocalReceiptUrls] = useState<string[]>([]);

  // ================= Form Fields - OUTSTATION =================
  const [outFromCity, setOutFromCity] = useState('');
  const [outToCity, setOutToCity] = useState('');
  const [outStartDate, setOutStartDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [outEndDate, setOutEndDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [tripDaysInput, setTripDaysInput] = useState<string>('1');
  const [outPurpose, setOutPurpose] = useState('');

  // 1. Travel Fare
  const [travelMode, setTravelMode] = useState('Train');
  const [travelBookingRef, setTravelBookingRef] = useState('');
  const [travelAmount, setTravelAmount] = useState<string>('');
  const [travelBillFiles, setTravelBillFiles] = useState<File[]>([]);
  const [existingTravelReceiptUrls, setExistingTravelReceiptUrls] = useState<string[]>([]);

  // 2. Hotel / Stay
  const [hotelName, setHotelName] = useState('');
  const [hotelNights, setHotelNights] = useState<string>('1');
  const [hotelAmount, setHotelAmount] = useState<string>('');
  const [hotelBillFiles, setHotelBillFiles] = useState<File[]>([]);
  const [existingHotelReceiptUrls, setExistingHotelReceiptUrls] = useState<string[]>([]);

  // 3. Food / Meals
  const [foodDesc, setFoodDesc] = useState('');
  const [foodAmount, setFoodAmount] = useState<string>('');
  const [foodBillFiles, setFoodBillFiles] = useState<File[]>([]);
  const [existingFoodReceiptUrls, setExistingFoodReceiptUrls] = useState<string[]>([]);

  // 4. Other - Laundry & Other Expenses
  const [otherDesc, setOtherDesc] = useState('');
  const [otherAmount, setOtherAmount] = useState<string>('');
  const [otherBillFiles, setOtherBillFiles] = useState<File[]>([]);
  const [existingOtherReceiptUrls, setExistingOtherReceiptUrls] = useState<string[]>([]);

  // 5. Custom "Create New" Options added by user
  const [customItems, setCustomItems] = useState<CustomOutstationItem[]>([]);

  // 6. DA (Daily Allowance)
  const [daMode, setDaMode] = useState<'per_day' | 'direct'>('per_day');
  const [daDailyRate, setDaDailyRate] = useState<string>('500');
  const [daCustomAmount, setDaCustomAmount] = useState<string>('');

  // Full-Bill Receipt Viewer Dialog
  const [viewerState, setViewerState] = useState<{
    open: boolean;
    receipts: ClaimReceiptItem[];
    index: number;
    claimNumber?: string | null;
    employeeName?: string | null;
  }>({ open: false, receipts: [], index: 0 });

  const openClaimReceipts = (
    exp: ExpenseRecord,
    targetUrl?: string,
    targetFieldKey?: string,
    targetTripIdx?: number
  ) => {
    const list = collectClaimReceipts(exp, getNormalizedEntries(exp));
    if (list.length === 0) return;
    let idx = 0;
    if (targetUrl) {
      const found = list.findIndex(
        (r) =>
          r.url === targetUrl &&
          (targetFieldKey === undefined || r.fieldKey === targetFieldKey) &&
          (targetTripIdx === undefined || r.tripIndex === targetTripIdx)
      );
      if (found >= 0) idx = found;
      else {
        const byUrl = list.findIndex((r) => r.url === targetUrl);
        if (byUrl >= 0) idx = byUrl;
      }
    }
    setViewerState({
      open: true,
      receipts: list,
      index: idx,
      claimNumber: exp.claim_number || null,
      employeeName: employee?.name || null,
    });
  };

  const openSingleReceiptPreview = (url: string, label: string, fieldKey: ClaimReceiptItem['fieldKey'] = 'legacy') => {
    setViewerState({
      open: true,
      receipts: [
        {
          id: `preview_${Date.now()}`,
          url,
          fieldKey,
          fieldLabel: label,
          shortLabel: label,
          tripIndex: 0,
          tripLabel: 'Attached File',
          amount: 0,
          details: '',
          fileIndex: 1,
          totalInField: 1,
          fileName: getReceiptDisplayName(url, label),
          isPdf: isPdfReceiptUrl(url),
        },
      ],
      index: 0,
      claimNumber: editingExpense?.claim_number || null,
      employeeName: employee?.name || null,
    });
  };

  // Unified Detail & History View Modal (Local, Outstation, Manual)
  const [selectedDetailRecord, setSelectedDetailRecord] = useState<ExpenseRecord | null>(null);

  const { toast } = useToast();

  useEffect(() => {
    loadData();

    const channel = supabase
      .channel('employee-expenses-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'employee_expenses' },
        () => {
          loadData();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [session, selectedMonth]);

  const loadData = async () => {
    try {
      setLoading(true);
      const empData = await resolveCurrentEmployee(session?.user);
      if (!empData) return;
      setEmployee(empData);
      const bName = empData.organization?.name || getCachedBusinessName();
      if (bName) setBusinessName(bName);

      const orgPrefs = (empData.organization as any)?.invoice_preferences || {};
      if (orgPrefs.advance_payment_enabled && orgPrefs.advance_payment_allotments?.[empData.id]) {
        setAdvanceAllotment(orgPrefs.advance_payment_allotments[empData.id]);
      } else {
        setAdvanceAllotment(null);
      }

      // 1. Fetch Vehicle Rates for Org
      if (empData.org_id) {
        const { data: rates } = await supabase
          .from('vehicle_rate_configs' as any)
          .select('*')
          .eq('org_id', empData.org_id);
        if (rates && rates.length > 0) {
          const rMap: Record<string, number> = { bike: 3.50, car: 8.00, auto: 5.00 };
          rates.forEach((r: any) => {
            rMap[r.vehicle_type] = Number(r.rate_per_km);
          });
          setVehicleRates(rMap);
        }
      }

      // 2. Fetch Expenses for current employee
      let expQuery = supabase
        .from('employee_expenses' as any)
        .select('*');

      if (empData.auth_user_id && empData.auth_user_id !== empData.id) {
        expQuery = expQuery.or(`employee_id.eq.${empData.id},employee_id.eq.${empData.auth_user_id}`);
      } else {
        expQuery = expQuery.eq('employee_id', empData.id);
      }

      const { data: expList, error } = await expQuery.order('expense_date', { ascending: false });

      if (error) throw error;
      const loadedList = (expList as any[]) || [];
      setExpenses(loadedList);
      setSelectedDetailRecord((prev) =>
        prev ? loadedList.find((r) => r.id === prev.id) || null : null
      );
    } catch (err: any) {
      console.error('Error loading expenses:', err);
      toast({
        title: 'Error loading expenses',
        description: err.message,
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  // Local Travel Real-time Calculation
  const currentLocalRate = localVehicle === 'auto' ? 0 : (vehicleRates[localVehicle] || (localVehicle === 'car' ? 8.00 : 3.50));
  const parsedLocalKM = parseFloat(localKM) || 0;
  const parsedLocalFare = parseFloat(localFare) || 0;
  const calculatedLocalAmount = localVehicle === 'auto'
    ? Math.round(parsedLocalFare * 100) / 100
    : Math.round(parsedLocalKM * currentLocalRate * 100) / 100;

  // Outstation Trip Days Calculation
  const calculateTripDays = () => {
    try {
      if (!outStartDate || !outEndDate) return 1;
      const start = parseISO(outStartDate);
      const end = parseISO(outEndDate);
      const diff = differenceInCalendarDays(end, start);
      return diff >= 0 ? diff + 1 : 1;
    } catch {
      return 1;
    }
  };

  const tripDays = calculateTripDays();

  const handleTripDaysChange = (newDaysRaw: string) => {
    const sanitized = newDaysRaw.replace(/[^0-9]/g, '');
    setTripDaysInput(sanitized);
    if (!sanitized) return;
    const parsed = parseInt(sanitized, 10);
    if (!isNaN(parsed) && parsed >= 1) {
      const clamped = Math.min(365, parsed);
      if (clamped !== parsed) setTripDaysInput(String(clamped));
      const baseStart = outStartDate ? parseISO(outStartDate) : new Date();
      const nextEnd = addDays(baseStart, clamped - 1);
      setOutEndDate(format(nextEnd, 'yyyy-MM-dd'));
    }
  };

  const syncDatesFromPickers = (nextStart: string, nextEnd: string) => {
    setOutStartDate(nextStart);
    setOutEndDate(nextEnd);
    try {
      if (nextStart && nextEnd) {
        const diff = differenceInCalendarDays(parseISO(nextEnd), parseISO(nextStart));
        setTripDaysInput(String(diff >= 0 ? diff + 1 : 1));
      }
    } catch {
      setTripDaysInput('1');
    }
  };

  // Custom Outstation Items Helpers
  const addCustomOutstationItem = () => {
    setCustomItems((prev) => [
      ...prev,
      {
        id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: '',
        description: '',
        amount: '',
        files: [],
        existingReceiptUrls: [],
      },
    ]);
  };

  const updateCustomOutstationItem = (id: string, patch: Partial<CustomOutstationItem>) => {
    setCustomItems((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const removeCustomOutstationItem = (id: string) => {
    setCustomItems((prev) => prev.filter((item) => item.id !== id));
  };

  // Outstation Gross Auto-Sum Calculation
  const valTravel = parseFloat(travelAmount) || 0;
  const valHotel = parseFloat(hotelAmount) || 0;
  const valFood = parseFloat(foodAmount) || 0;
  const valOther = parseFloat(otherAmount) || 0;
  const valCustomTotal = customItems.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0);
  const valDA = 0;
  const calculatedOutstationGross = Math.round((valTravel + valHotel + valFood + valOther + valCustomTotal) * 100) / 100;

  // Validate File (Max 2MB, JPG, JPEG, PNG, BMP, WEBP, PDF; GIF strictly disallowed)
  const validateReceiptFile = (file: File): { valid: boolean; error?: string } => {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const mime = file.type.toLowerCase();

    if (ext === 'gif' || mime === 'image/gif') {
      return {
        valid: false,
        error: 'GIF files are not supported. Please upload a receipt in JPG, JPEG, PNG, BMP, WEBP, or PDF format.'
      };
    }

    const MAX_SIZE_BYTES = 2 * 1024 * 1024;
    if (file.size > MAX_SIZE_BYTES) {
      const sizeMB = (file.size / (1024 * 1024)).toFixed(2);
      return {
        valid: false,
        error: `File size exceeds 2MB limit (Selected: ${sizeMB} MB). Please select an image or PDF under 2MB.`
      };
    }

    const ALLOWED_EXTS = ['jpg', 'jpeg', 'png', 'bmp', 'webp', 'pdf'];
    if (!ALLOWED_EXTS.includes(ext)) {
      return {
        valid: false,
        error: `Unsupported format (.${ext}). Supported formats: JPG, JPEG, PNG, BMP, WEBP, and PDF.`
      };
    }

    return { valid: true };
  };

  const renderMultiReceiptField = (opts: {
    label: string;
    fieldKey: ClaimReceiptItem['fieldKey'];
    existingUrls: string[];
    newFiles: File[];
    onRemoveExisting: (url: string) => void;
    onAddFiles: (files: File[]) => void;
    onRemoveNew: (idx: number) => void;
  }) => {
    const totalCount = opts.existingUrls.length + opts.newFiles.length;
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <Label className="text-[11px] text-slate-600 font-medium flex items-center gap-1.5">
            <Paperclip className="h-3 w-3 text-slate-500" />
            <span>{opts.label}</span>
          </Label>
          <span className="text-[10px] text-slate-500 font-semibold">
            {totalCount > 0 ? `${totalCount} file${totalCount > 1 ? 's' : ''} attached` : 'Multiple files allowed • Max 2MB each'}
          </span>
        </div>
        <Input
          type="file"
          multiple
          accept=".jpg,.jpeg,.png,.bmp,.webp,.pdf,image/jpeg,image/png,image/bmp,image/webp,application/pdf"
          onChange={(e) => {
            const picked = Array.from(e.target.files || []);
            if (picked.length === 0) return;
            const validFiles: File[] = [];
            for (const f of picked) {
              const check = validateReceiptFile(f);
              if (!check.valid) {
                toast({ title: `Invalid File: ${f.name}`, description: check.error, variant: 'destructive' });
              } else {
                validFiles.push(f);
              }
            }
            if (validFiles.length > 0) {
              opts.onAddFiles(validFiles);
            }
            e.target.value = '';
          }}
          className="h-8 text-[11px] bg-white cursor-pointer"
        />
        {(opts.existingUrls.length > 0 || opts.newFiles.length > 0) && (
          <div className="space-y-1 pt-0.5">
            {opts.existingUrls.map((url, idx) => (
              <div
                key={`ex_${url}_${idx}`}
                className="flex items-center justify-between gap-2 text-[11px] text-blue-800 bg-blue-50 border border-blue-200 px-2 py-1.5 rounded-md"
              >
                <button
                  type="button"
                  onClick={() => openSingleReceiptPreview(url, opts.label, opts.fieldKey)}
                  className="flex items-center gap-1.5 min-w-0 hover:underline text-left font-medium"
                >
                  {isPdfReceiptUrl(url) ? (
                    <FileText className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                  ) : (
                    <img src={url} alt="" className="w-6 h-6 rounded object-contain bg-white border border-blue-100 shrink-0" />
                  )}
                  <span className="truncate">
                    Saved #{idx + 1}: {getReceiptDisplayName(url, 'Receipt')}
                  </span>
                  <Eye className="h-3 w-3 shrink-0 text-blue-600" />
                </button>
                <button
                  type="button"
                  onClick={() => opts.onRemoveExisting(url)}
                  className="text-rose-600 hover:text-rose-800 font-bold text-[10px] px-1.5 shrink-0"
                  title="Remove saved file"
                >
                  Remove
                </button>
              </div>
            ))}
            {opts.newFiles.map((file, idx) => (
              <div
                key={`nw_${file.name}_${idx}_${file.size}`}
                className="flex items-center justify-between gap-2 text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-1 rounded-md"
              >
                <span className="truncate font-medium">
                  ✓ New #{idx + 1}: {file.name} ({(file.size / 1024).toFixed(1)} KB)
                </span>
                <button
                  type="button"
                  onClick={() => opts.onRemoveNew(idx)}
                  className="text-rose-600 font-bold px-1 shrink-0"
                  title="Remove selected file"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  // File Upload Helper
  const uploadReceipt = async (file: File, folderPrefix = ''): Promise<string | null> => {
    try {
      const check = validateReceiptFile(file);
      if (!check.valid) {
        toast({ title: 'Upload Rejected', description: check.error, variant: 'destructive' });
        return null;
      }
      const ext = file.name.split('.').pop();
      const sanitizedPrefix = folderPrefix ? `${folderPrefix}_` : '';
      const fileName = `${employee.org_id}/${employee.id}/${sanitizedPrefix}${Date.now()}_${Math.random().toString(36).substring(7)}.${ext}`;
      
      const { error: uploadError } = await supabase.storage
        .from('expense-receipts')
        .upload(fileName, file, {
          cacheControl: '3600',
          upsert: false,
        });

      if (uploadError) throw uploadError;

      const { data: publicUrlData } = supabase.storage
        .from('expense-receipts')
        .getPublicUrl(fileName);

      return publicUrlData.publicUrl;
    } catch (err: any) {
      console.error('Receipt upload failed:', err);
      return null;
    }
  };

  const canEditExpense = (exp: ExpenseRecord) => exp.status === 'submitted' || exp.status === 'draft';

  const getExpenseTimeline = (exp: ExpenseRecord): ActivityHistoryItem[] => {
    if (Array.isArray(exp.activity_history) && exp.activity_history.length > 0) {
      return exp.activity_history;
    }
    const entries: ActivityHistoryItem[] = [
      {
        at: exp.created_at,
        actor: employee?.name || 'Employee',
        role: 'employee',
        action: exp.status === 'draft' ? 'Saved as Monthly Draft' : 'Claim Submitted',
        details: `${exp.category_name} • Claimed ₹${Number(exp.amount || 0).toLocaleString('en-IN')}`,
      },
    ];
    if (exp.updated_at && exp.updated_at !== exp.created_at && !exp.reviewed_at) {
      entries.push({
        at: exp.updated_at,
        actor: employee?.name || 'Employee',
        role: 'employee',
        action: 'Claim Updated',
        details: `Updated claim amount: ₹${Number(exp.amount || 0).toLocaleString('en-IN')}`,
      });
    }
    if (exp.reviewed_at) {
      entries.push({
        at: exp.reviewed_at,
        actor: 'Business HR',
        role: 'hr',
        action: exp.status === 'rejected' ? 'Claim Rejected' : 'Claim Approved',
        details:
          exp.status === 'rejected'
            ? exp.rejection_reason || 'Rejected by HR'
            : `Approved ₹${Number(exp.approved_amount !== undefined ? exp.approved_amount : exp.amount).toLocaleString('en-IN')}`,
      });
    }
    if (exp.paid_at) {
      entries.push({
        at: exp.paid_at,
        actor: 'Business HR',
        role: 'hr',
        action: 'Paid',
        details: `${exp.payment_method ? `Via ${exp.payment_method}` : 'Settled'}${exp.payment_ref_no ? ` • Ref: ${exp.payment_ref_no}` : ''}`,
      });
    }
    return entries;
  };

  const getNormalizedEntries = (exp: ExpenseRecord): any[] => {
    if (Array.isArray(exp.entries) && exp.entries.length > 0) {
      return exp.entries;
    }
    if (exp.expense_type === 'outstation') {
      const d = exp.outstation_details || {};
      return [
        {
          id: `legacy_${exp.id}`,
          trip_start_date: exp.trip_start_date || d.start_date || exp.expense_date,
          trip_end_date: exp.trip_end_date || d.end_date || exp.trip_start_date || exp.expense_date,
          trip_days: d.trip_days || 1,
          travel_from: d.trip_from || exp.travel_from || '',
          travel_to: d.trip_to || exp.travel_to || '',
          purpose: d.purpose || '',
          amount: Number(exp.amount || 0),
          receipt_url: exp.receipt_url || null,
          outstation_details: d,
          created_at: exp.created_at,
        },
      ];
    }
    return [
      {
        id: `legacy_${exp.id}`,
        expense_date: exp.expense_date,
        vehicle_type: exp.vehicle_type || 'bike',
        distance_km: Number(exp.distance_km || 0),
        rate_per_km: Number(exp.rate_per_km || 0),
        amount: Number(exp.amount || 0),
        travel_from: exp.travel_from || '',
        travel_to: exp.travel_to || '',
        description: exp.description || '',
        receipt_url: exp.receipt_url || null,
        created_at: exp.created_at,
      },
    ];
  };

  const buildParentSummaryPayload = (expType: 'travel_km' | 'outstation', entriesList: any[], fallbackDate: string) => {
    const totalAmount = Math.round(entriesList.reduce((s, x) => s + (Number(x.amount) || 0), 0) * 100) / 100;
    const firstReceipt = entriesList.find((x) => x.receipt_url)?.receipt_url || null;

    if (expType === 'travel_km') {
      const sorted = [...entriesList].sort((a, b) => (a.expense_date || '').localeCompare(b.expense_date || ''));
      const totalKm = Math.round(sorted.reduce((s, x) => s + (Number(x.distance_km) || 0), 0) * 100) / 100;
      const latest = sorted[sorted.length - 1] || {};
      const first = sorted[0] || {};
      const vehicleLabels: Record<string, string> = {
        bike: 'Bike (2-Wheeler)',
        car: 'Car (4-Wheeler)',
        auto: 'Public Transport',
      };
      return {
        category_name: sorted.length === 1 ? `Local Travel (${vehicleLabels[first.vehicle_type] || first.vehicle_type || 'Bike'})` : 'Local Travel (Monthly Sheet)',
        expense_type: 'travel_km',
        expense_date: latest.expense_date || fallbackDate,
        amount: totalAmount,
        vehicle_type: latest.vehicle_type || 'bike',
        distance_km: totalKm,
        rate_per_km: latest.rate_per_km || 0,
        travel_from: sorted.length === 1 ? first.travel_from || null : `${sorted.length} Local Entries`,
        travel_to: sorted.length === 1 ? first.travel_to || null : `${first.expense_date} → ${latest.expense_date}`,
        description:
          sorted.length === 1
            ? first.description || `Local travel by ${vehicleLabels[first.vehicle_type] || 'Bike'}`
            : `${sorted.length} daily local entries • Total ${totalKm} KM`,
        receipt_url: firstReceipt,
        entries: sorted,
      };
    }

    const sorted = [...entriesList].sort((a, b) => (a.trip_start_date || '').localeCompare(b.trip_start_date || ''));
    const first = sorted[0] || {};
    const last = sorted[sorted.length - 1] || {};
    const minStart = sorted[0]?.trip_start_date || fallbackDate;
    const maxEnd = sorted.reduce(
      (maxD, x) => ((x.trip_end_date || x.trip_start_date || '') > maxD ? x.trip_end_date || x.trip_start_date : maxD),
      minStart
    );
    const totalDays = sorted.reduce((s, x) => s + (Number(x.trip_days) || 1), 0);
    return {
      category_name: sorted.length === 1 ? 'Outstation Travel' : 'Outstation Travel (Monthly Sheet)',
      expense_type: 'outstation',
      expense_date: minStart,
      trip_start_date: minStart,
      trip_end_date: maxEnd,
      amount: totalAmount,
      travel_from: sorted.length === 1 ? first.travel_from || null : `${sorted.length} Outstation Trips`,
      travel_to:
        sorted.length === 1
          ? first.travel_to || null
          : sorted.map((t) => `${t.travel_from || '?'}→${t.travel_to || '?'}`).join(', ').slice(0, 140),
      description:
        sorted.length === 1
          ? first.outstation_details?.purpose || `${first.travel_from} → ${first.travel_to} (${first.trip_days || 1} Days)`
          : `${sorted.length} outstation trips (${totalDays} total days)`,
      receipt_url: firstReceipt,
      outstation_details: {
        ...(first.outstation_details || {}),
        trips_count: sorted.length,
        trip_days: totalDays,
        gross_amount: totalAmount,
      },
      entries: sorted,
    };
  };

  const findOpenDraftCard = (expType: 'travel_km' | 'outstation', dateStr: string): ExpenseRecord | null => {
    const monthKey = (dateStr || '').slice(0, 7);
    if (
      targetCardForAddon &&
      targetCardForAddon.status === 'draft' &&
      targetCardForAddon.expense_type === expType &&
      (!monthKey || targetCardForAddon.expense_date.startsWith(monthKey))
    ) {
      return targetCardForAddon;
    }
    if (!monthKey) return null;
    return (
      expenses.find(
        (e) => e.status === 'draft' && e.expense_type === expType && e.expense_date.startsWith(monthKey)
      ) || null
    );
  };

  const openAddEntryToCard = (card: ExpenseRecord) => {
    if (card.status !== 'draft') {
      toast({
        title: 'Card Already Sent',
        description: 'The claim card for this month has already been submitted to HR. Click "+ New Claim" to add a new claim.',
        variant: 'destructive',
      });
      return;
    }
    resetForm();
    const isOut = card.expense_type === 'outstation';
    const cardMonth = (card.expense_date || '').slice(0, 7);
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    const defaultDate = todayStr.startsWith(cardMonth) ? todayStr : card.expense_date;

    setTargetCardForAddon(card);
    setClaimType(isOut ? 'outstation' : 'local');
    if (isOut) {
      setOutStartDate(defaultDate);
      setOutEndDate(defaultDate);
      setTripDaysInput('1');
    } else {
      setLocalDate(defaultDate);
    }
    setSelectedDetailRecord(null);
    setModalOpen(true);
  };

  const openEditSubEntry = (exp: ExpenseRecord, entryToEdit?: any) => {
    if (!canEditExpense(exp)) {
      toast({
        title: 'Editing Locked',
        description: 'Approved ya settled expense claims ko edit nahi kiya ja sakta.',
        variant: 'destructive',
      });
      return;
    }

    const normalized = getNormalizedEntries(exp);
    const targetEntry = entryToEdit || normalized[0];
    if (!targetEntry) return;

    resetForm();
    setEditingExpense(exp);
    setEditingEntryId(targetEntry.id);

    if (exp.expense_type === 'outstation') {
      setClaimType('outstation');
      const d = targetEntry.outstation_details || exp.outstation_details || {};
      const items = d.items || {};
      setOutFromCity(targetEntry.travel_from || d.trip_from || exp.travel_from || '');
      setOutToCity(targetEntry.travel_to || d.trip_to || exp.travel_to || '');
      const sDate = targetEntry.trip_start_date || d.start_date || exp.expense_date;
      const eDate = targetEntry.trip_end_date || d.end_date || sDate;
      setOutStartDate(sDate);
      setOutEndDate(eDate);
      try {
        const diff = differenceInCalendarDays(parseISO(eDate), parseISO(sDate));
        setTripDaysInput(String(diff >= 0 ? diff + 1 : targetEntry.trip_days || d.trip_days || 1));
      } catch {
        setTripDaysInput(String(targetEntry.trip_days || d.trip_days || 1));
      }
      setOutPurpose(targetEntry.purpose || d.purpose || '');

      setTravelMode(items.travel?.mode || 'Train');
      setTravelBookingRef(items.travel?.booking_ref || '');
      setTravelAmount(items.travel?.amount ? String(items.travel.amount) : '');
      setExistingTravelReceiptUrls(extractReceiptUrls(items.travel));

      setHotelName(items.hotel?.hotel_name || '');
      setHotelNights(items.hotel?.nights ? String(items.hotel.nights) : '1');
      setHotelAmount(items.hotel?.amount ? String(items.hotel.amount) : '');
      setExistingHotelReceiptUrls(extractReceiptUrls(items.hotel));

      setFoodDesc(items.food?.description || '');
      setFoodAmount(items.food?.amount ? String(items.food.amount) : '');
      setExistingFoodReceiptUrls(extractReceiptUrls(items.food));

      setOtherDesc(items.other?.description || '');
      setOtherAmount(items.other?.amount ? String(items.other.amount) : '');
      setExistingOtherReceiptUrls(extractReceiptUrls(items.other));

      if (Array.isArray(items.custom_items)) {
        setCustomItems(
          items.custom_items.map((c: any, idx: number) => ({
            id: c.id || `custom_edit_${idx}`,
            name: c.name || '',
            description: c.description || '',
            amount: c.amount ? String(c.amount) : '',
            files: [],
            existingReceiptUrls: extractReceiptUrls(c),
          }))
        );
      }

      if (items.da?.mode === 'direct') {
        setDaMode('direct');
        setDaCustomAmount(items.da?.amount ? String(items.da.amount) : '');
      } else {
        setDaMode('per_day');
        setDaDailyRate(items.da?.daily_rate !== undefined && items.da?.daily_rate !== null ? String(items.da.daily_rate) : '500');
      }
    } else if (exp.expense_type === 'travel_km') {
      setClaimType('local');
      const vType = targetEntry.vehicle_type === 'car' || targetEntry.vehicle_type === 'auto' ? targetEntry.vehicle_type : 'bike';
      setLocalVehicle(vType);
      setLocalDate(targetEntry.expense_date || exp.expense_date || format(new Date(), 'yyyy-MM-dd'));
      setLocalFrom(targetEntry.travel_from || '');
      setLocalTo(targetEntry.travel_to || '');
      setLocalKM(targetEntry.distance_km ? String(targetEntry.distance_km) : '');
      setLocalFare(vType === 'auto' && targetEntry.amount ? String(targetEntry.amount) : '');
      const savedMode = targetEntry.transport_mode || 'Cab';
      const presetModes = ['Cab', 'Auto', 'Bus', 'Metro', 'Train'];
      if (presetModes.includes(savedMode)) {
        setLocalTransportMode(savedMode);
        setLocalTransportModeOther('');
      } else {
        setLocalTransportMode('Other');
        setLocalTransportModeOther(savedMode);
      }
      setLocalPurpose(targetEntry.description || '');
      setExistingLocalReceiptUrls(
        extractReceiptUrls(targetEntry, normalized.length === 1 ? exp.receipt_url : null)
      );
    } else {
      setClaimType('others');
      const entriesToEdit = normalized.length > 0 ? normalized : [targetEntry];
      // CRITICAL: never fall back to parent exp.receipt_url when multiple entries exist (prevents bill mixup across entries).
      setOthersEntries(
        entriesToEdit.map((item: any, idx: number) => ({
          id: item.id || `oth_edit_${idx}_${Date.now()}`,
          title: item.title || item.category_name || exp.category_name || '',
          date: item.expense_date || exp.expense_date || format(new Date(), 'yyyy-MM-dd'),
          amount: item.amount ? String(item.amount) : (entriesToEdit.length === 1 && exp.amount ? String(exp.amount) : ''),
          description: item.description || (entriesToEdit.length === 1 ? exp.description || '' : ''),
          files: [],
          existingReceiptUrls: extractReceiptUrls(item, entriesToEdit.length === 1 ? exp.receipt_url : null),
        }))
      );
    }

    setSelectedDetailRecord(null);
    setModalOpen(true);
  };

  const handleDeleteSubEntry = async (exp: ExpenseRecord, entryId: string) => {
    if (!canEditExpense(exp)) {
      toast({ title: 'Locked', description: 'Approved claim entries cannot be deleted.', variant: 'destructive' });
      return;
    }
    const existingList = getNormalizedEntries(exp);
    const remaining = existingList.filter((item) => item.id !== entryId);
    if (remaining.length === 0) {
      await handleDelete(exp.id);
      return;
    }
    if (!confirm('Are you sure you want to remove this entry from the monthly card?')) return;

    try {
      const nowIso = new Date().toISOString();
      const summaryFields = buildParentSummaryPayload(
        exp.expense_type === 'outstation' ? 'outstation' : 'travel_km',
        remaining,
        exp.expense_date
      );
      const nextHist: ActivityHistoryItem[] = [
        ...getExpenseTimeline(exp),
        {
          at: nowIso,
          actor: employee?.name || 'Employee',
          role: 'employee',
          action: 'Entry Removed from Sheet',
          details: `Remaining ${remaining.length} entr${remaining.length > 1 ? 'ies' : 'y'} • New Total ₹${Number(summaryFields.amount).toLocaleString('en-IN')}`,
        },
      ];
      const { error } = await supabase
        .from('employee_expenses' as any)
        .update({
          ...summaryFields,
          activity_history: nextHist,
          updated_at: nowIso,
        })
        .eq('id', exp.id)
        .in('status', ['draft', 'submitted']);
      if (error) throw error;

      toast({ title: 'Entry Removed', description: `Card updated (${remaining.length} entries left).` });
      await loadData();
    } catch (err: any) {
      toast({ title: 'Remove Failed', description: err.message, variant: 'destructive' });
    }
  };

  // Submit Claim Handler (Add to Monthly Card / Create Card / Edit specific entry)
  const handleSubmitClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!employee?.id || !employee?.org_id) return;

    if (editingExpense && !canEditExpense(editingExpense)) {
      toast({
        title: 'Editing Not Allowed',
        description: 'This expense has already been reviewed/approved and cannot be edited.',
        variant: 'destructive',
      });
      return;
    }

    setSubmitting(true);
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    const nowIso = new Date().toISOString();

    try {
      if (claimType === 'local') {
        if (localDate > todayStr) {
          toast({
            title: 'Future Date Not Allowed',
            description: 'You cannot claim travel expenses for a future date. Please select today or a past date.',
            variant: 'destructive',
          });
          setSubmitting(false);
          return;
        }

        if (localVehicle === 'auto') {
          if (localTransportMode === 'Other' && !localTransportModeOther.trim()) {
            toast({
              title: 'Transport Mode Required',
              description: 'Please enter which public transport mode you used.',
              variant: 'destructive',
            });
            setSubmitting(false);
            return;
          }
          if (!parsedLocalFare || parsedLocalFare <= 0) {
            toast({
              title: 'Fare Amount Required',
              description: 'Please enter a valid fare amount (₹) for Public Transport.',
              variant: 'destructive',
            });
            setSubmitting(false);
            return;
          }
        } else if (!parsedLocalKM || parsedLocalKM <= 0) {
          toast({
            title: 'Invalid Distance',
            description: 'Please enter a valid travel distance in kilometers (KM).',
            variant: 'destructive',
          });
          setSubmitting(false);
          return;
        }

        const newlyUploadedLocal: string[] = [];
        for (const f of localReceiptFiles) {
          const u = await uploadReceipt(f, 'local');
          if (!u) {
            toast({
              title: 'Receipt Upload Failed',
              description: `Could not upload "${f.name}". Please retry before saving.`,
              variant: 'destructive',
            });
            setSubmitting(false);
            return;
          }
          newlyUploadedLocal.push(u);
        }
        const finalLocalUrls = Array.from(new Set([...existingLocalReceiptUrls, ...newlyUploadedLocal]));
        const uploadedUrl: string | null = finalLocalUrls[0] || null;

        const vehicleLabels: Record<string, string> = {
          bike: 'Bike (2-Wheeler)',
          car: 'Car (4-Wheeler)',
          auto: 'Public Transport',
        };

        const effectiveTransportMode =
          localVehicle === 'auto'
            ? localTransportMode === 'Other'
              ? localTransportModeOther.trim()
              : localTransportMode
            : null;

        const newLocalEntry = {
          id: editingEntryId || `loc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          expense_date: localDate,
          vehicle_type: localVehicle,
          transport_mode: effectiveTransportMode,
          distance_km: parsedLocalKM,
          rate_per_km: currentLocalRate,
          amount: calculatedLocalAmount,
          travel_from: localFrom.trim() || null,
          travel_to: localTo.trim() || null,
          description:
            localPurpose.trim() ||
            (effectiveTransportMode
              ? `Local travel by Public Transport (${effectiveTransportMode})`
              : `Local travel by ${vehicleLabels[localVehicle] || localVehicle}`),
          receipt_url: uploadedUrl,
          receipt_urls: finalLocalUrls,
          created_at: editingEntryId ? undefined : nowIso,
          updated_at: nowIso,
        };

        const targetCard = editingExpense || findOpenDraftCard('travel_km', localDate);

        if (targetCard) {
          const prevEntries = getNormalizedEntries(targetCard);
          const nextEntries = editingExpense && editingEntryId
            ? prevEntries.map((item) => (item.id === editingEntryId ? { ...item, ...newLocalEntry, created_at: item.created_at || nowIso } : item))
            : [...prevEntries, newLocalEntry];

          const summaryFields = buildParentSummaryPayload('travel_km', nextEntries, localDate);
          const historyEntry: ActivityHistoryItem = {
            at: nowIso,
            actor: employee.name || 'Employee',
            role: 'employee',
            action: editingExpense ? 'Entry Edited' : 'Added Entry to Monthly Local Card',
            details: `${localDate} • ${parsedLocalKM} KM (${vehicleLabels[localVehicle]}) • ₹${calculatedLocalAmount.toFixed(2)} • Sheet Total: ₹${Number(summaryFields.amount).toLocaleString('en-IN')}`,
          };

          const { error } = await supabase
            .from('employee_expenses' as any)
            .update({
              ...summaryFields,
              status: targetCard.status,
              activity_history: [...getExpenseTimeline(targetCard), historyEntry],
              updated_at: nowIso,
            })
            .eq('id', targetCard.id)
            .in('status', ['submitted', 'draft']);
          if (error) throw error;

          toast({
            title: editingExpense ? 'Entry Updated!' : 'Added to Same Monthly Local Card!',
            description: `${nextEntries.length} entr${nextEntries.length > 1 ? 'ies' : 'y'} in Local card • Sheet Total: ₹${Number(summaryFields.amount).toLocaleString('en-IN')}.`,
          });
        } else {
          const summaryFields = buildParentSummaryPayload('travel_km', [newLocalEntry], localDate);
          const historyEntry: ActivityHistoryItem = {
            at: nowIso,
            actor: employee.name || 'Employee',
            role: 'employee',
            action: 'Monthly Local Card Started (Draft)',
            details: `${localDate} • ${parsedLocalKM} KM (${vehicleLabels[localVehicle]}) • ₹${calculatedLocalAmount.toFixed(2)}`,
          };

          const { error } = await supabase.from('employee_expenses' as any).insert({
            org_id: employee.org_id,
            employee_id: employee.id,
            ...summaryFields,
            status: 'draft',
            activity_history: [historyEntry],
            updated_at: nowIso,
          });
          if (error) throw error;

          toast({
            title: 'Monthly Local Card Created (Draft)!',
            description: `₹${calculatedLocalAmount.toFixed(2)} saved. You can add more days to this card anytime using "+ Add Entry".`,
          });
        }
      } else if (claimType === 'outstation') {
        // ================= Validation for Outstation =================
        if (!outFromCity.trim() || !outToCity.trim()) {
          toast({
            title: 'Missing Route Details',
            description: 'Please enter From City and Destination City.',
            variant: 'destructive',
          });
          setSubmitting(false);
          return;
        }

        if (!outStartDate || !outEndDate) {
          toast({
            title: 'Trip Dates Required',
            description: 'Please select both Trip Start Date and Trip End Date.',
            variant: 'destructive',
          });
          setSubmitting(false);
          return;
        }

        if (outEndDate < outStartDate) {
          toast({
            title: 'Invalid Date Range',
            description: 'Trip End Date cannot be before Trip Start Date.',
            variant: 'destructive',
          });
          setSubmitting(false);
          return;
        }

        // Validate custom items
        const activeCustomItems = customItems.filter(
          (item) =>
            item.name.trim() ||
            (parseFloat(item.amount) || 0) > 0 ||
            item.description.trim() ||
            item.files.length > 0 ||
            item.existingReceiptUrls.length > 0
        );
        const unnamedCustom = activeCustomItems.find((item) => !item.name.trim());
        if (unnamedCustom) {
          toast({
            title: 'Custom Option Name Required',
            description: 'Please enter an Expense Name for your custom created option.',
            variant: 'destructive',
          });
          setSubmitting(false);
          return;
        }

        if (calculatedOutstationGross <= 0) {
          toast({
            title: 'Amount Required',
            description: 'Please enter at least one expense amount (Travel, Hotel, Food, Other, or Custom).',
            variant: 'destructive',
          });
          setSubmitting(false);
          return;
        }

        // Upload all optional files in parallel, strictly keyed by exact field/item ID
        const uploadTasks: Promise<{ key: string; fieldLabel: string; fileName: string; url: string | null }>[] = [];
        const queueFiles = (key: string, fieldLabel: string, prefix: string, files: File[]) => {
          files.forEach((f) => {
            uploadTasks.push(
              uploadReceipt(f, prefix).then((url) => ({ key, fieldLabel, fileName: f.name, url }))
            );
          });
        };

        queueFiles('travel', '1. Travel Fare / Tickets', 'out_travel', travelBillFiles);
        queueFiles('hotel', '2. Hotel / Lodging', 'out_hotel', hotelBillFiles);
        queueFiles('food', '3. Food / Meals', 'out_food', foodBillFiles);
        queueFiles('other', '4. Other (Laundry & Miscellaneous)', 'out_other', otherBillFiles);
        activeCustomItems.forEach((cItem) => {
          const slug = slugifyReceiptPrefix(cItem.name);
          queueFiles(`custom_${cItem.id}`, `Custom: ${cItem.name.trim()}`, `out_custom_${slug}`, cItem.files);
        });

        const uploadResults = await Promise.all(uploadTasks);
        const failed = uploadResults.filter((r) => !r.url);
        if (failed.length > 0) {
          toast({
            title: 'Bill Upload Failed',
            description: `Could not upload: ${failed.map((f) => `${f.fieldLabel} (${f.fileName})`).join(', ')}. Claim was not saved.`,
            variant: 'destructive',
          });
          setSubmitting(false);
          return;
        }

        const urlsByKey: Record<string, string[]> = {};
        uploadResults.forEach((r) => {
          if (!r.url) return;
          if (!urlsByKey[r.key]) urlsByKey[r.key] = [];
          urlsByKey[r.key].push(r.url);
        });

        const mergeUrls = (existing: string[], added?: string[]) =>
          Array.from(new Set([...(existing || []), ...(added || [])].filter(Boolean)));

        const finalTravelUrls = mergeUrls(existingTravelReceiptUrls, urlsByKey['travel']);
        const finalHotelUrls = mergeUrls(existingHotelReceiptUrls, urlsByKey['hotel']);
        const finalFoodUrls = mergeUrls(existingFoodReceiptUrls, urlsByKey['food']);
        const finalOtherUrls = mergeUrls(existingOtherReceiptUrls, urlsByKey['other']);

        const receiptsList: Array<{ type: string; field_key: string; label: string; url: string; file_index: number; total_in_field: number }> = [];
        const pushReceiptGroup = (type: string, fieldKey: string, label: string, urls: string[]) => {
          urls.forEach((url, idx) => {
            receiptsList.push({ type, field_key: fieldKey, label, url, file_index: idx + 1, total_in_field: urls.length });
          });
        };
        pushReceiptGroup('travel', 'travel', '1. Travel Fare / Tickets', finalTravelUrls);
        pushReceiptGroup('hotel', 'hotel', '2. Hotel / Lodging', finalHotelUrls);
        pushReceiptGroup('food', 'food', '3. Food / Meals', finalFoodUrls);
        pushReceiptGroup('other', 'other', '4. Other (Laundry & Miscellaneous)', finalOtherUrls);

        const serializedCustomItems = activeCustomItems.map((cItem) => {
          const itemUrls = mergeUrls(cItem.existingReceiptUrls, urlsByKey[`custom_${cItem.id}`]);
          pushReceiptGroup('custom', cItem.id, cItem.name.trim(), itemUrls);
          return {
            id: cItem.id,
            name: cItem.name.trim(),
            description: cItem.description.trim() || null,
            amount: parseFloat(cItem.amount) || 0,
            receipt_url: itemUrls[0] || null,
            receipt_urls: itemUrls,
          };
        });

        const allTripUrls = receiptsList.map((r) => r.url);
        const primaryReceiptUrl = allTripUrls.length > 0 ? allTripUrls[0] : null;

        const outstationDetails = {
          trip_from: outFromCity.trim(),
          trip_to: outToCity.trim(),
          start_date: outStartDate,
          end_date: outEndDate,
          trip_days: tripDays,
          purpose: outPurpose.trim(),
          items: {
            travel: {
              mode: travelMode,
              booking_ref: travelBookingRef.trim() || null,
              amount: valTravel,
              receipt_url: finalTravelUrls[0] || null,
              receipt_urls: finalTravelUrls,
            },
            hotel: {
              hotel_name: hotelName.trim() || null,
              nights: parseInt(hotelNights) || 1,
              amount: valHotel,
              receipt_url: finalHotelUrls[0] || null,
              receipt_urls: finalHotelUrls,
            },
            food: {
              description: foodDesc.trim() || null,
              amount: valFood,
              receipt_url: finalFoodUrls[0] || null,
              receipt_urls: finalFoodUrls,
            },
            other: {
              description: otherDesc.trim() || null,
              amount: valOther,
              receipt_url: finalOtherUrls[0] || null,
              receipt_urls: finalOtherUrls,
            },
            custom_items: serializedCustomItems,
            da: {
              mode: daMode,
              days: tripDays,
              daily_rate: daMode === 'per_day' ? (parseFloat(daDailyRate) || 0) : null,
              amount: valDA,
            }
          },
          receipts: receiptsList,
          gross_amount: calculatedOutstationGross,
        };

        const customSummaryParts = serializedCustomItems.map((c) => `${c.name}: ₹${c.amount}`);
        const summaryDesc = `${outFromCity.trim()} → ${outToCity.trim()} (${tripDays} Days) | Travel: ₹${valTravel}, Hotel: ₹${valHotel}, Food: ₹${valFood}, Other: ₹${valOther}${customSummaryParts.length > 0 ? `, ${customSummaryParts.join(', ')}` : ''}${outPurpose.trim() ? ` — ${outPurpose.trim()}` : ''}`;

        const newOutEntry = {
          id: editingEntryId || `out_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          trip_start_date: outStartDate,
          trip_end_date: outEndDate,
          trip_days: tripDays,
          travel_from: outFromCity.trim(),
          travel_to: outToCity.trim(),
          purpose: outPurpose.trim() || null,
          amount: calculatedOutstationGross,
          receipt_url: primaryReceiptUrl,
          receipt_urls: allTripUrls,
          outstation_details: outstationDetails,
          created_at: editingEntryId ? undefined : nowIso,
          updated_at: nowIso,
        };

        if (editingExpense) {
          const prevEntries = getNormalizedEntries(editingExpense);
          const nextEntries = editingEntryId
            ? prevEntries.map((item) => (item.id === editingEntryId ? { ...item, ...newOutEntry, created_at: item.created_at || nowIso } : item))
            : [...prevEntries, newOutEntry];

          const summaryFields = buildParentSummaryPayload('outstation', nextEntries, outStartDate);
          const historyEntry: ActivityHistoryItem = {
            at: nowIso,
            actor: employee.name || 'Employee',
            role: 'employee',
            action: 'Outstation Trip Edited',
            details: `${outFromCity.trim()} → ${outToCity.trim()} (${tripDays} Days) • ₹${calculatedOutstationGross.toLocaleString('en-IN')}`,
          };

          const { error } = await supabase
            .from('employee_expenses' as any)
            .update({
              ...summaryFields,
              status: editingExpense.status,
              activity_history: [...getExpenseTimeline(editingExpense), historyEntry],
              updated_at: nowIso,
            })
            .eq('id', editingExpense.id)
            .in('status', ['submitted', 'draft']);
          if (error) throw error;

          toast({
            title: 'Outstation Expense Updated!',
            description: `${outFromCity.trim()} → ${outToCity.trim()} (${tripDays} Days) • ₹${Number(summaryFields.amount).toLocaleString('en-IN')}.`,
          });
        } else {
          const summaryFields = buildParentSummaryPayload('outstation', [newOutEntry], outStartDate);
          const historyEntry: ActivityHistoryItem = {
            at: nowIso,
            actor: employee.name || 'Employee',
            role: 'employee',
            action: 'Outstation Expense Submitted for Approval',
            details: `${outFromCity.trim()} → ${outToCity.trim()} (${tripDays} Days) • ₹${calculatedOutstationGross.toLocaleString('en-IN')}`,
          };

          const { data: insertedOut, error } = await supabase
            .from('employee_expenses' as any)
            .insert({
              org_id: employee.org_id,
              employee_id: employee.id,
              ...summaryFields,
              status: 'submitted',
              activity_history: [historyEntry],
              updated_at: nowIso,
            })
            .select('id, claim_number')
            .single();
          if (error) throw error;

          const claimNo = (insertedOut as any)?.claim_number;
          toast({
            title: 'Outstation Expense Submitted for Approval!',
            description: claimNo
              ? `Claim #${claimNo} (${outFromCity} → ${outToCity} • ₹${calculatedOutstationGross.toLocaleString('en-IN')}) sent to HR for approval.`
              : `₹${calculatedOutstationGross.toLocaleString('en-IN')} (${outFromCity} → ${outToCity}) sent to HR for approval.`,
          });
        }
      } else if (claimType === 'others') {
        for (let i = 0; i < othersEntries.length; i++) {
          const entry = othersEntries[i];
          const amt = parseFloat(entry.amount) || 0;
          if (!entry.title.trim()) {
            toast({
              title: `Entry #${i + 1}: Title Required`,
              description: 'Please enter an expense title or category for every entry.',
              variant: 'destructive',
            });
            setSubmitting(false);
            return;
          }
          if (!entry.date) {
            toast({
              title: `Entry #${i + 1}: Date Required`,
              description: 'Please select an expense date for every entry.',
              variant: 'destructive',
            });
            setSubmitting(false);
            return;
          }
          if (amt <= 0) {
            toast({
              title: `Entry #${i + 1}: Valid Amount Required`,
              description: 'Please enter an amount greater than ₹0 for every entry.',
              variant: 'destructive',
            });
            setSubmitting(false);
            return;
          }
        }

        const othersUploadTasks: Promise<{ entryIdx: number; entryTitle: string; fileName: string; url: string | null }>[] = [];
        othersEntries.forEach((entry, idx) => {
          const slug = slugifyReceiptPrefix(entry.title);
          entry.files.forEach((f) => {
            othersUploadTasks.push(
              uploadReceipt(f, `others_${idx + 1}_${slug}`).then((url) => ({
                entryIdx: idx,
                entryTitle: entry.title.trim(),
                fileName: f.name,
                url,
              }))
            );
          });
        });
        const othersUploadRes = await Promise.all(othersUploadTasks);
        const failedOthers = othersUploadRes.filter((r) => !r.url);
        if (failedOthers.length > 0) {
          toast({
            title: 'Bill Upload Failed',
            description: `Could not upload: ${failedOthers.map((f) => `Entry #${f.entryIdx + 1} (${f.entryTitle} - ${f.fileName})`).join(', ')}. Claim was not saved.`,
            variant: 'destructive',
          });
          setSubmitting(false);
          return;
        }
        const addedByEntryIdx: Record<number, string[]> = {};
        othersUploadRes.forEach((r) => {
          if (!r.url) return;
          if (!addedByEntryIdx[r.entryIdx]) addedByEntryIdx[r.entryIdx] = [];
          addedByEntryIdx[r.entryIdx].push(r.url);
        });

        const serializedEntries = othersEntries.map((entry, idx) => {
          const cleanTitle = entry.title.trim();
          const amt = Math.round((parseFloat(entry.amount) || 0) * 100) / 100;
          const entryUrls = Array.from(new Set([...entry.existingReceiptUrls, ...(addedByEntryIdx[idx] || [])].filter(Boolean)));
          return {
            id: entry.id,
            title: cleanTitle,
            category_name: cleanTitle,
            expense_date: entry.date,
            amount: amt,
            description: entry.description.trim() || cleanTitle,
            receipt_url: entryUrls[0] || null,
            receipt_urls: entryUrls,
            created_at: nowIso,
            updated_at: nowIso,
          };
        });

        const totalOthersAmount = Math.round(
          serializedEntries.reduce((sum, item) => sum + item.amount, 0) * 100
        ) / 100;
        const firstEntry = serializedEntries[0];
        const latestDate = serializedEntries
          .map((e) => e.expense_date)
          .sort()
          .slice(-1)[0] || format(new Date(), 'yyyy-MM-dd');
        const firstReceiptUrl = serializedEntries.find((e) => e.receipt_url)?.receipt_url || null;
        const parentCategory =
          serializedEntries.length === 1
            ? firstEntry.title
            : `Others (${serializedEntries.length} Entries)`;
        const parentDesc =
          serializedEntries.length === 1
            ? firstEntry.description
            : serializedEntries.map((e) => `${e.title}: ₹${e.amount.toLocaleString('en-IN')}`).join(' | ');

        if (editingExpense) {
          const historyEntry: ActivityHistoryItem = {
            at: nowIso,
            actor: employee.name || 'Employee',
            role: 'employee',
            action: 'Others Expense Edited',
            details: `${parentCategory} • ₹${totalOthersAmount.toLocaleString('en-IN')}`,
          };

          const { error } = await supabase
            .from('employee_expenses' as any)
            .update({
              category_name: parentCategory,
              expense_date: latestDate,
              amount: totalOthersAmount,
              description: parentDesc,
              receipt_url: firstReceiptUrl,
              entries: serializedEntries,
              activity_history: [...getExpenseTimeline(editingExpense), historyEntry],
              updated_at: nowIso,
            })
            .eq('id', editingExpense.id)
            .in('status', ['submitted', 'draft']);
          if (error) throw error;

          toast({
            title: 'Expense Updated!',
            description: `${parentCategory} • ₹${totalOthersAmount.toLocaleString('en-IN')} updated.`,
          });
        } else {
          const historyEntry: ActivityHistoryItem = {
            at: nowIso,
            actor: employee.name || 'Employee',
            role: 'employee',
            action: 'Others Expense Submitted for Approval',
            details: `${parentCategory} • ₹${totalOthersAmount.toLocaleString('en-IN')}`,
          };

          const { data: insertedOther, error } = await supabase
            .from('employee_expenses' as any)
            .insert({
              org_id: employee.org_id,
              employee_id: employee.id,
              category_name: parentCategory,
              expense_type: 'manual',
              expense_date: latestDate,
              amount: totalOthersAmount,
              description: parentDesc,
              receipt_url: firstReceiptUrl,
              entries: serializedEntries,
              status: 'submitted',
              activity_history: [historyEntry],
              updated_at: nowIso,
            })
            .select('id, claim_number')
            .single();
          if (error) throw error;

          const claimNo = (insertedOther as any)?.claim_number;
          toast({
            title: 'Expense Submitted for Approval!',
            description: claimNo
              ? `Claim #${claimNo} (${parentCategory} • ₹${totalOthersAmount.toLocaleString('en-IN')}) sent to HR for approval.`
              : `${parentCategory} (₹${totalOthersAmount.toLocaleString('en-IN')}) sent to HR for approval.`,
          });
        }
      }

      // Reset form & reload
      setModalOpen(false);
      resetForm();
      loadData();
    } catch (err: any) {
      toast({
        title: 'Submission Failed',
        description: err.message,
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const resetForm = () => {
    setEditingExpense(null);
    setEditingEntryId(null);
    setTargetCardForAddon(null);
    setClaimType(null);
    setLocalVehicle('bike');
    setLocalDate(format(new Date(), 'yyyy-MM-dd'));
    setLocalKM('');
    setLocalFare('');
    setLocalTransportMode('Cab');
    setLocalTransportModeOther('');
    setLocalFrom('');
    setLocalTo('');
    setLocalPurpose('');
    setLocalReceiptFiles([]);
    setExistingLocalReceiptUrls([]);

    const todayDefault = format(new Date(), 'yyyy-MM-dd');
    setOutFromCity('');
    setOutToCity('');
    setOutStartDate(todayDefault);
    setOutEndDate(todayDefault);
    setTripDaysInput('1');
    setOutPurpose('');
    setTravelBookingRef('');
    setTravelAmount('');
    setTravelBillFiles([]);
    setExistingTravelReceiptUrls([]);
    setHotelName('');
    setHotelNights('1');
    setHotelAmount('');
    setHotelBillFiles([]);
    setExistingHotelReceiptUrls([]);
    setFoodDesc('');
    setFoodAmount('');
    setFoodBillFiles([]);
    setExistingFoodReceiptUrls([]);
    setOtherDesc('');
    setOtherAmount('');
    setOtherBillFiles([]);
    setExistingOtherReceiptUrls([]);
    setCustomItems([]);
    setDaCustomAmount('');
    setOthersEntries([createEmptyOtherEntry()]);
  };

  // Delete/Cancel draft or submitted claim
  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to cancel and delete this expense claim?')) return;
    try {
      const { error } = await supabase
        .from('employee_expenses' as any)
        .delete()
        .eq('id', id);

      if (error) throw error;
      toast({ title: 'Claim Removed' });
      setExpenses((prev) => prev.filter((e) => e.id !== id));
    } catch (err: any) {
      toast({ title: 'Delete Failed', description: err.message, variant: 'destructive' });
    }
  };

  // Monthly Drafts Ready to Submit to HR
  const monthAllExpenses = expenses.filter((e) =>
    selectedMonth ? e.expense_date.startsWith(selectedMonth) : true
  );
  const draftExpensesInMonth = monthAllExpenses.filter((e) => e.status === 'draft');
  const draftTotalAmount = draftExpensesInMonth.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const otherMonthDraftsCount = expenses.filter(
    (e) => e.status === 'draft' && selectedMonth && !e.expense_date.startsWith(selectedMonth)
  ).length;

  // Submit all draft expenses of selectedMonth together to HR
  const handleSubmitMonthToHR = async () => {
    if (!employee?.id || draftExpensesInMonth.length === 0) return;
    setSubmittingMonth(true);
    try {
      const nowIso = new Date().toISOString();
      const monthLabel = selectedMonth
        ? format(parseISO(`${selectedMonth}-01`), 'MMMM yyyy')
        : 'Selected Period';

      const results = await Promise.all(
        draftExpensesInMonth.map((exp) => {
          const hist = getExpenseTimeline(exp);
          const nextHist: ActivityHistoryItem[] = [
            ...hist,
            {
              at: nowIso,
              actor: employee.name || 'Employee',
              role: 'employee',
              action: 'Submitted to HR (Monthly Batch)',
              details: `Sent ${monthLabel} expense entry (₹${Number(exp.amount || 0).toLocaleString('en-IN')}) for HR approval`,
            },
          ];
          return supabase
            .from('employee_expenses' as any)
            .update({
              status: 'submitted',
              activity_history: nextHist,
              updated_at: nowIso,
            })
            .eq('id', exp.id)
            .eq('status', 'draft')
            .select('id, claim_number');
        })
      );

      const firstErr = results.find((r) => r.error)?.error;
      if (firstErr) throw firstErr;

      const generatedNumbers = results
        .flatMap((r) => (Array.isArray(r.data) ? r.data : []))
        .map((row: any) => row.claim_number)
        .filter(Boolean);

      toast({
        title: `${draftExpensesInMonth.length} Expense${draftExpensesInMonth.length > 1 ? 's' : ''} Sent to HR!`,
        description:
          generatedNumbers.length > 0
            ? `Unique 6-digit claim numbers generated: ${generatedNumbers.slice(0, 4).map((n) => `#${n}`).join(', ')}${generatedNumbers.length > 4 ? ` +${generatedNumbers.length - 4} more` : ''}`
            : `${monthLabel} claims submitted to HR for approval.`,
      });

      setSubmitMonthDialogOpen(false);
      await loadData();
    } catch (err: any) {
      toast({
        title: 'Monthly Submit Failed',
        description: err.message,
        variant: 'destructive',
      });
    } finally {
      setSubmittingMonth(false);
    }
  };

  // Filtered List
  const filteredList = expenses.filter((e) => {
    if (selectedMonth && !e.expense_date.startsWith(selectedMonth)) return false;
    if (statusFilter !== 'all' && e.status !== statusFilter) return false;
    return true;
  });

  // Summary Metrics
  const totalClaimed = filteredList.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const totalApproved = filteredList
    .filter((e) => e.status === 'approved' || e.status === 'paid')
    .reduce((sum, e) => sum + Number(e.approved_amount !== undefined ? e.approved_amount : e.amount), 0);
  const totalPending = filteredList
    .filter((e) => e.status === 'submitted')
    .reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const totalPaid = filteredList
    .filter((e) => e.status === 'paid')
    .reduce((sum, e) => sum + Number(e.approved_amount !== undefined ? e.approved_amount : e.amount), 0);
  const totalDistanceKM = filteredList
    .filter((e) => e.expense_type === 'travel_km')
    .reduce((sum, e) => sum + Number(e.distance_km || 0), 0);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'draft':
        return <Badge className="bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-100 font-semibold text-[11px]">Draft (Not Sent)</Badge>;
      case 'submitted':
        return <Badge className="bg-amber-100 text-amber-800 border-amber-300 hover:bg-amber-100 font-semibold text-[11px]">Pending Review</Badge>;
      case 'approved':
        return <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 hover:bg-emerald-100 font-semibold text-[11px]">Approved</Badge>;
      case 'paid':
        return <Badge className="bg-blue-100 text-blue-800 border-blue-300 hover:bg-blue-100 font-semibold text-[11px]">Paid</Badge>;
      case 'rejected':
        return <Badge className="bg-rose-100 text-rose-800 border-rose-300 hover:bg-rose-100 font-semibold text-[11px]">Rejected</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  return (
    <div className="p-3 sm:p-6 max-w-6xl mx-auto space-y-5 pb-32 overflow-x-hidden">
      {/* Modern Curved Hero Banner */}
      <div className="relative overflow-hidden rounded-[28px] sm:rounded-[32px] bg-gradient-to-r from-[#0a192f] via-[#0d284e] to-[#1e3a8a] p-5 sm:p-7 shadow-[0_12px_36px_rgba(10,25,47,0.18)] text-white">
        {/* Glow Accents */}
        <div className="absolute -top-12 -right-12 w-48 h-48 rounded-full bg-gradient-to-br from-[#2563eb]/30 to-[#ff6b00]/20 blur-2xl pointer-events-none" />
        <div className="absolute -bottom-10 -left-10 w-40 h-40 rounded-full bg-cyan-400/10 blur-xl pointer-events-none" />

        <div className="relative z-10 flex items-center justify-between gap-3 sm:gap-4">
          <div className="min-w-0">
            <div className="flex items-center">
              <div className="w-1.5 h-12 sm:h-14 rounded-full bg-gradient-to-b from-cyan-400 via-[#ff6b00] to-[#ff6b00] mr-3 shrink-0 shadow-sm" />
              <div>
                <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight leading-tight">
                  Expenses &<br />Travel Claims
                </h1>
              </div>
            </div>
            <p className="text-xs sm:text-sm font-medium text-blue-100/90 mt-2 sm:mt-2.5 max-w-[280px] sm:max-w-md">
              Submit, track and manage your reimbursement claims
            </p>
          </div>

          {/* 3D Illustrated Wallet / Receipt Graphic */}
          <div className="relative shrink-0 w-24 h-20 sm:w-32 sm:h-28 select-none pointer-events-none">
            <svg viewBox="0 0 140 120" className="w-full h-full drop-shadow-[0_10px_20px_rgba(0,0,0,0.3)]" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M125 15C132 18 135 28 130 35C124 33 120 25 125 15Z" fill="#ff6b00" opacity="0.8" />
              <path d="M132 45C138 48 140 55 136 60C132 58 130 52 132 45Z" fill="#f97316" opacity="0.6" />
              <rect x="24" y="24" width="92" height="80" rx="18" fill="#1e40af" opacity="0.35" transform="rotate(-4 70 64)" />
              <g transform="rotate(-3 70 60)">
                {/* Wallet Outer */}
                <rect x="25" y="22" width="90" height="72" rx="16" fill="white" />
                <path d="M25 32C25 26.4772 29.4772 22 35 22H105C110.523 22 115 26.4772 115 32V38H25V32Z" fill="url(#exp_head)" />
                {/* Receipt slip popping out */}
                <rect x="36" y="10" width="38" height="24" rx="4" fill="#f8fafc" stroke="#e2e8f0" strokeWidth="1" />
                <rect x="42" y="16" width="26" height="3" rx="1.5" fill="#cbd5e1" />
                <rect x="42" y="22" width="18" height="3" rx="1.5" fill="#ff6b00" />
                {/* Wallet flap & clasp */}
                <path d="M75 50H115V72H75C68.9249 72 64 67.0751 64 61C64 54.9249 68.9249 50 75 50Z" fill="#ff6b00" />
                <circle cx="80" cy="61" r="5" fill="white" />
                {/* Rupee coin graphic */}
                <circle cx="48" cy="66" r="15" fill="url(#rupee_grad)" filter="drop-shadow(0 4px 8px rgba(37,99,235,0.35))" />
                <text x="48" y="72" textAnchor="middle" fill="white" fontSize="17" fontWeight="900" fontFamily="sans-serif">₹</text>
              </g>
              <defs>
                <linearGradient id="exp_head" x1="25" y1="22" x2="115" y2="38" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#ff6b00" />
                  <stop offset="1" stopColor="#ea580c" />
                </linearGradient>
                <linearGradient id="rupee_grad" x1="33" y1="51" x2="63" y2="81" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#3b82f6" />
                  <stop offset="1" stopColor="#1d4ed8" />
                </linearGradient>
              </defs>
            </svg>
          </div>
        </div>
      </div>

      {/* Employee Advance Payment Balance Banner (shown only if allotted by HR) */}
      {advanceAllotment && (
        <div className="p-3.5 rounded-2xl bg-gradient-to-r from-indigo-50 via-blue-50 to-white border border-indigo-200 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-indigo-600 text-white">
              <Coins className="h-4 w-4" />
            </div>
            <div>
              <span className="text-xs font-bold text-indigo-950 block">Advance Payment Balance</span>
              <span className="text-[11px] text-indigo-700">
                Allotted: ₹{Number(advanceAllotment.allotted_amount || 0).toLocaleString('en-IN')} • Approved claims auto-deduct from this balance
              </span>
            </div>
          </div>
          <div className="text-right">
            <span className="text-[10px] font-semibold uppercase text-indigo-600 block">Remaining</span>
            <span className="text-lg font-extrabold text-indigo-950">
              ₹{Number(advanceAllotment.remaining_balance || 0).toLocaleString('en-IN')}
            </span>
          </div>
        </div>
      )}

      {/* Control Row: Month Filter & New Claim CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Layers className="w-5 h-5 text-blue-600" />
          <h2 className="text-lg sm:text-xl font-black text-[#0a192f] tracking-tight">Claims Overview</h2>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="flex-1 sm:w-36 bg-white shadow-xs h-10 text-xs font-bold rounded-xl border-slate-200"
          />
          <Button
            onClick={() => {
              resetForm();
              setModalOpen(true);
            }}
            className="bg-gradient-to-r from-[#ff6b00] to-[#ea580c] hover:opacity-95 text-white gap-1.5 shadow-sm h-10 text-xs font-bold px-4 rounded-xl whitespace-nowrap active:scale-95 transition-all"
          >
            <Plus className="h-4 w-4 shrink-0" /> New Claim
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card className="bg-white border-slate-200 shadow-sm">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-slate-500 uppercase">Total Logged</p>
            <h3 className="text-xl font-bold text-slate-900 mt-0.5">₹{totalClaimed.toLocaleString('en-IN')}</h3>
            <p className="text-[11px] text-slate-400 mt-1">
              {filteredList.length} entries{draftExpensesInMonth.length > 0 ? ` (${draftExpensesInMonth.length} draft)` : ''}
            </p>
          </CardContent>
        </Card>

        <Card className="bg-white border-slate-200 shadow-sm">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-amber-600 uppercase">Pending Review</p>
            <h3 className="text-xl font-bold text-amber-700 mt-0.5">₹{totalPending.toLocaleString('en-IN')}</h3>
            <p className="text-[11px] text-slate-400 mt-1">Sent to HR</p>
          </CardContent>
        </Card>

        <Card className="bg-white border-slate-200 shadow-sm">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-emerald-600 uppercase">Approved</p>
            <h3 className="text-xl font-bold text-emerald-700 mt-0.5">₹{totalApproved.toLocaleString('en-IN')}</h3>
            <p className="text-[11px] text-slate-400 mt-1">Ready for payment</p>
          </CardContent>
        </Card>

        <Card className="bg-white border-slate-200 shadow-sm">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-blue-600 uppercase">Paid</p>
            <h3 className="text-xl font-bold text-blue-700 mt-0.5">₹{totalPaid.toLocaleString('en-IN')}</h3>
            <p className="text-[11px] text-slate-400 mt-1">{totalDistanceKM > 0 ? `${totalDistanceKM.toFixed(1)} KM logged` : 'Paid'}</p>
          </CardContent>
        </Card>
      </div>

      {/* Monthly Bulk Submit Banner (Send Month's Drafts to HR Together) */}
      {(draftExpensesInMonth.length > 0 || otherMonthDraftsCount > 0) && (
        <Card className="border-orange-200 bg-gradient-to-r from-orange-50 via-amber-50/70 to-white shadow-sm">
          <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <Badge className="bg-orange-600 text-white hover:bg-orange-600 text-[11px] font-bold">
                  Monthly Batch Ready
                </Badge>
                <span className="text-sm font-bold text-slate-900">
                  {draftExpensesInMonth.length > 0
                    ? `${draftExpensesInMonth.reduce((sum, e) => sum + getNormalizedEntries(e).length, 0)} Entries across ${draftExpensesInMonth.length} Monthly Card${draftExpensesInMonth.length > 1 ? 's' : ''} in Draft (₹${draftTotalAmount.toLocaleString('en-IN')})`
                    : `${otherMonthDraftsCount} Draft Card${otherMonthDraftsCount > 1 ? 's' : ''} in Another Month`}
                </span>
              </div>
              <p className="text-xs text-slate-600">
                {draftExpensesInMonth.length > 0
                  ? `Submit all draft Local and Outstation travel claims for ${selectedMonth ? format(parseISO(`${selectedMonth}-01`), 'MMMM yyyy') : 'the selected month'} together for HR approval.`
                  : 'Select another month from the month selector above to view and submit drafts from that period.'}
              </p>
            </div>
            {draftExpensesInMonth.length > 0 && (
              <Button
                type="button"
                onClick={() => setSubmitMonthDialogOpen(true)}
                disabled={submittingMonth}
                className="bg-orange-600 hover:bg-orange-700 text-white font-semibold gap-2 shadow-sm shrink-0 h-9 text-xs px-4"
              >
                <Send className="h-3.5 w-3.5" />
                Submit for Approval ({draftExpensesInMonth.length})
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* Expense History Table / Cards */}
      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="p-3.5 sm:p-4 border-b flex flex-row items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="h-4 w-4 text-slate-500 shrink-0" />
            <CardTitle className="text-sm sm:text-base font-semibold text-slate-900 truncate">Claim History</CardTitle>
          </div>

          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-28 sm:w-32 h-8 text-xs bg-white shrink-0">
              <SelectValue placeholder="All" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              <SelectItem value="draft">Draft (Unsent)</SelectItem>
              <SelectItem value="submitted">Pending</SelectItem>
              <SelectItem value="approved">Approved</SelectItem>
              <SelectItem value="paid">Paid</SelectItem>
              <SelectItem value="rejected">Rejected</SelectItem>
            </SelectContent>
          </Select>
        </CardHeader>
        <CardContent className="p-0">
          {filteredList.length === 0 ? (
            <div className="py-16 px-4 text-center text-slate-500">
              <Receipt className="h-10 w-10 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-medium">No expenses submitted for this month.</p>
              <p className="text-xs text-slate-400 mt-1">Tap &quot;+ New Claim&quot; to log a Local or Outstation claim.</p>
            </div>
          ) : (
            <>
              {/* Mobile Native Card View (Zero Horizontal Scroll) */}
              <div className="md:hidden p-3 space-y-3 bg-slate-50/50">
                {filteredList.map((exp) => {
                  const rowEntries = getNormalizedEntries(exp);
                  const entryCount = rowEntries.length;
                  return (
                    <div
                      key={exp.id}
                      onClick={() => setSelectedDetailRecord(exp)}
                      className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs space-y-2.5 active:scale-[0.99] transition-all cursor-pointer"
                    >
                      {/* Top row: Type + Count Badges & Status */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                          {exp.expense_type === 'outstation' ? (
                            <Badge className="bg-indigo-50 text-indigo-700 border-indigo-200 gap-1 font-semibold text-[11px]">
                              <Plane className="h-3 w-3 shrink-0" /> Outstation
                            </Badge>
                          ) : exp.expense_type === 'travel_km' ? (
                            <Badge className="bg-amber-50 text-amber-800 border-amber-300 gap-1 font-semibold text-[11px]">
                              {exp.vehicle_type === 'car' ? <Car className="h-3 w-3 shrink-0" /> : exp.vehicle_type === 'auto' ? <Bus className="h-3 w-3 shrink-0" /> : <Bike className="h-3 w-3 shrink-0" />}
                              Local Monthly
                            </Badge>
                          ) : (
                            <Badge className="bg-slate-100 text-slate-800 border-slate-200 font-semibold text-[11px]">
                              {exp.category_name}
                            </Badge>
                          )}
                          <Badge className="bg-slate-100 text-slate-700 border-slate-200 text-[10px] font-bold">
                            {entryCount} {exp.expense_type === 'outstation' ? (entryCount === 1 ? 'Trip' : 'Trips') : (entryCount === 1 ? 'Entry' : 'Entries')}
                          </Badge>
                        </div>
                        <div className="shrink-0">{getStatusBadge(exp.status)}</div>
                      </div>

                      {/* Middle row: Date, Tracking # & Amount */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap text-xs text-slate-600 font-medium">
                            <span>{format(parseISO(exp.expense_date), 'dd MMM yyyy')}</span>
                            {exp.claim_number ? (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700 font-mono text-[10px] font-bold">
                                #{exp.claim_number}
                              </span>
                            ) : exp.status === 'draft' ? (
                              <span className="text-[10px] text-orange-600 font-semibold">Draft Card</span>
                            ) : null}
                          </div>
                          {exp.expense_type === 'travel_km' && (
                            <div className="text-[11px] text-amber-700 font-semibold mt-0.5">
                              {entryCount > 1
                                ? `Total ${exp.distance_km} KM logged`
                                : `${exp.distance_km} KM @ ₹${exp.rate_per_km}/KM`}
                            </div>
                          )}
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-base font-extrabold text-slate-900 leading-tight">
                            ₹{Number(exp.amount).toLocaleString('en-IN')}
                          </div>
                          {(exp.status === 'approved' || exp.status === 'paid') && (
                            <div className="text-[11px] font-bold text-emerald-700 mt-0.5">
                              Appr: ₹{Number(exp.approved_amount !== undefined ? exp.approved_amount : exp.amount).toLocaleString('en-IN')}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Route / Description / Rejection */}
                      <div className="text-xs text-slate-700 bg-slate-50/90 rounded-xl px-2.5 py-2 border border-slate-100 space-y-1">
                        {exp.expense_type === 'outstation' ? (
                          <>
                            <div className="font-semibold text-slate-900 flex items-start gap-1.5">
                              <MapPin className="h-3.5 w-3.5 text-indigo-500 shrink-0 mt-0.5" />
                              <span className="break-words">
                                {entryCount > 1
                                  ? `${rowEntries[0]?.travel_from || exp.travel_from || 'Tour'} → ${rowEntries[0]?.travel_to || exp.travel_to || ''} + ${entryCount - 1} more trip${entryCount - 1 > 1 ? 's' : ''}`
                                  : `${exp.outstation_details?.trip_from || exp.travel_from} → ${exp.outstation_details?.trip_to || exp.travel_to} (${exp.outstation_details?.trip_days || 1} Days)`}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 line-clamp-2 pl-5">
                              {exp.outstation_details?.purpose || exp.description || 'Outstation official tour'}
                            </p>
                          </>
                        ) : exp.expense_type === 'travel_km' ? (
                          <>
                            <div className="font-semibold text-slate-900 flex items-start gap-1.5">
                              <MapPin className="h-3.5 w-3.5 text-orange-500 shrink-0 mt-0.5" />
                              <span className="break-words">
                                {entryCount > 1
                                  ? `${rowEntries[0]?.travel_from || 'Start'} → ${rowEntries[0]?.travel_to || 'End'} + ${entryCount - 1} more`
                                  : `${exp.travel_from || 'Start'} → ${exp.travel_to || 'End'}`}
                              </span>
                            </div>
                            {exp.description && (
                              <p className="text-[11px] text-slate-500 line-clamp-2 pl-5">{exp.description}</p>
                            )}
                          </>
                        ) : (
                          <p className="text-[11px] text-slate-600 line-clamp-2">{exp.description || exp.merchant_name || '—'}</p>
                        )}
                        {exp.rejection_reason && (
                          <div className="text-rose-600 text-[11px] font-semibold flex items-start gap-1 pt-0.5">
                            <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                            <span className="break-words">Reason: {exp.rejection_reason}</span>
                          </div>
                        )}
                      </div>

                      {/* Footer Actions */}
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {exp.status === 'draft' && exp.expense_type !== 'outstation' && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                openAddEntryToCard(exp);
                              }}
                              className="h-7 text-[11px] px-2.5 gap-1 font-semibold border-orange-300 text-orange-700 bg-orange-50 hover:bg-orange-100"
                            >
                              <Plus className="h-3 w-3" /> Add Entry
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedDetailRecord(exp);
                            }}
                            className="h-7 text-[11px] px-2.5 gap-1 text-indigo-700 border-indigo-200 bg-indigo-50/50 hover:bg-indigo-100"
                          >
                            <Eye className="h-3 w-3" /> {entryCount > 1 ? `Entries (${entryCount})` : 'Details'}
                          </Button>
                          {(() => {
                            const rc = collectClaimReceipts(exp, rowEntries).length;
                            if (rc === 0) return null;
                            return (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openClaimReceipts(exp);
                                }}
                                className="h-7 text-[11px] px-2 gap-1 text-orange-700 border-orange-200 bg-orange-50/70 hover:bg-orange-100 font-semibold"
                                title="View all attached bills"
                              >
                                <Paperclip className="h-3 w-3" /> {rc} {rc === 1 ? 'Bill' : 'Bills'}
                              </Button>
                            );
                          })()}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {canEditExpense(exp) ? (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (entryCount <= 1) {
                                    openEditSubEntry(exp, rowEntries[0]);
                                  } else {
                                    setSelectedDetailRecord(exp);
                                  }
                                }}
                                className="h-7 w-7 p-0 text-slate-500 hover:text-orange-600 hover:bg-orange-50"
                                title={entryCount <= 1 ? 'Edit Entry' : 'Open Card to Edit Entries'}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDelete(exp.id);
                                }}
                                className="h-7 w-7 p-0 text-slate-400 hover:text-rose-600"
                                title="Delete Card"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </>
                          ) : (
                            <span className="inline-flex items-center px-1.5 text-slate-300" title="Locked after review">
                              <Lock className="h-3.5 w-3.5" />
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto">
                <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead className="w-24">Date</TableHead>
                  <TableHead>Type & Category</TableHead>
                  <TableHead>Trip / Breakdown</TableHead>
                  <TableHead className="text-right">Claim Amount</TableHead>
                  <TableHead className="text-right">Approved</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead className="text-center w-24">Details & Bills</TableHead>
                  <TableHead className="text-right w-16"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredList.map((exp) => {
                  const rowEntries = getNormalizedEntries(exp);
                  const entryCount = rowEntries.length;
                  return (
                  <TableRow
                    key={exp.id}
                    onClick={() => setSelectedDetailRecord(exp)}
                    className="hover:bg-orange-50/40 cursor-pointer transition-colors"
                    title="Click to view entries, details & history"
                  >
                    <TableCell className="text-xs text-slate-600 font-medium whitespace-nowrap">
                      <div>{format(parseISO(exp.expense_date), 'dd MMM yyyy')}</div>
                      {exp.claim_number ? (
                        <span className="inline-flex items-center gap-0.5 mt-1 px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700 font-mono text-[10px] font-bold">
                          #{exp.claim_number}
                        </span>
                      ) : exp.status === 'draft' ? (
                        <span className="inline-block mt-1 text-[10px] text-orange-600 font-semibold">
                          Monthly Draft Card
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      {exp.expense_type === 'outstation' ? (
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Badge className="bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100 gap-1 font-semibold text-[11px]">
                              <Plane className="h-3 w-3" /> {entryCount > 1 ? 'Outstation Monthly' : 'Outstation'}
                            </Badge>
                            <Badge className="bg-slate-100 text-slate-700 border-slate-200 text-[10px] font-bold">
                              {entryCount} {entryCount === 1 ? 'Trip' : 'Trips'}
                            </Badge>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-1">
                            {entryCount > 1
                              ? `${entryCount} trips combined in this month card`
                              : exp.travel_from && exp.travel_to
                              ? `${exp.travel_from} → ${exp.travel_to}`
                              : 'Tour Trip'}
                          </div>
                        </div>
                      ) : exp.expense_type === 'travel_km' ? (
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Badge className="bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100 gap-1 font-semibold text-[11px]">
                              {exp.vehicle_type === 'car' ? <Car className="h-3 w-3" /> : exp.vehicle_type === 'auto' ? <Bus className="h-3 w-3" /> : <Bike className="h-3 w-3" />}
                              Local Monthly
                            </Badge>
                            <Badge className="bg-slate-100 text-slate-700 border-slate-200 text-[10px] font-bold">
                              {entryCount} {entryCount === 1 ? 'Entry' : 'Entries'}
                            </Badge>
                          </div>
                          <div className="text-[11px] text-amber-700 font-medium mt-0.5">
                            {entryCount > 1
                              ? `Total ${exp.distance_km} KM logged`
                              : `${exp.distance_km} KM @ ₹${exp.rate_per_km}/KM`}
                          </div>
                        </div>
                      ) : (
                        <div className="font-semibold text-slate-800 text-xs">
                          {exp.category_name}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="max-w-xs text-xs text-slate-600">
                      {exp.expense_type === 'outstation' ? (
                        <div>
                          <div className="font-medium text-slate-800 truncate">
                            {entryCount > 1
                              ? `${rowEntries[0]?.travel_from || exp.travel_from || 'Tour'} → ${rowEntries[0]?.travel_to || exp.travel_to || ''} + ${entryCount - 1} more trip${entryCount - 1 > 1 ? 's' : ''}`
                              : `${exp.outstation_details?.trip_from || exp.travel_from} → ${exp.outstation_details?.trip_to || exp.travel_to} (${exp.outstation_details?.trip_days || 1} Days)`}
                          </div>
                          <div className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">
                            {exp.outstation_details?.purpose || exp.description || 'Outstation official tour'}
                          </div>
                        </div>
                      ) : exp.expense_type === 'travel_km' ? (
                        <div>
                          <div className="flex items-center gap-1 truncate font-medium text-slate-800">
                            <MapPin className="h-3 w-3 text-slate-400 shrink-0" />
                            <span>
                              {entryCount > 1
                                ? `${rowEntries[0]?.travel_from || 'Start'} → ${rowEntries[0]?.travel_to || 'End'} + ${entryCount - 1} more`
                                : `${exp.travel_from || 'Start'} → ${exp.travel_to || 'End'}`}
                            </span>
                          </div>
                          {exp.description && (
                            <div className="text-[11px] text-slate-500 truncate mt-0.5">
                              {exp.description}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="truncate block">{exp.description || exp.merchant_name || '—'}</span>
                      )}
                      {exp.rejection_reason && (
                        <div className="text-rose-600 text-[11px] font-semibold mt-1 flex items-center gap-1">
                          <AlertCircle className="h-3 w-3 shrink-0" /> Reason: {exp.rejection_reason}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-right font-bold text-slate-900 text-sm whitespace-nowrap">
                      ₹{Number(exp.amount).toLocaleString('en-IN')}
                    </TableCell>
                    <TableCell className="text-right font-bold text-emerald-700 text-sm whitespace-nowrap">
                      {exp.status === 'approved' || exp.status === 'paid' ? (
                        `₹${Number(exp.approved_amount !== undefined ? exp.approved_amount : exp.amount).toLocaleString('en-IN')}`
                      ) : (
                        '—'
                      )}
                    </TableCell>
                    <TableCell className="text-center">
                      {getStatusBadge(exp.status)}
                    </TableCell>
                    <TableCell className="text-center">
                      <div className="flex items-center justify-center gap-1">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedDetailRecord(exp);
                          }}
                          className="h-7 text-xs px-2 gap-1 text-indigo-700 border-indigo-200 bg-indigo-50/50 hover:bg-indigo-100"
                          title="Open All Entries & History"
                        >
                          <Eye className="h-3.5 w-3.5" /> {entryCount > 1 ? `Entries (${entryCount})` : exp.expense_type === 'outstation' ? 'Breakdown' : 'Details'}
                        </Button>
                        {(() => {
                          const rc = collectClaimReceipts(exp, rowEntries).length;
                          if (rc === 0) return null;
                          return (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                openClaimReceipts(exp);
                              }}
                              className="h-7 text-[11px] px-2 gap-1 text-orange-700 border-orange-200 bg-orange-50/70 hover:bg-orange-100 font-semibold"
                              title="View all attached bills"
                            >
                              <Paperclip className="h-3 w-3" /> {rc}
                            </Button>
                          );
                        })()}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        {exp.status === 'draft' && exp.expense_type !== 'outstation' && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              openAddEntryToCard(exp);
                            }}
                            className="h-7 text-[11px] px-2 gap-1 font-semibold border-orange-300 text-orange-700 bg-orange-50 hover:bg-orange-100"
                            title="Add next day / addon entry into this same card"
                          >
                            <Plus className="h-3 w-3" /> Add Entry
                          </Button>
                        )}
                        {canEditExpense(exp) ? (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (entryCount <= 1) {
                                  openEditSubEntry(exp, rowEntries[0]);
                                } else {
                                  setSelectedDetailRecord(exp);
                                }
                              }}
                              className="h-7 w-7 p-0 text-slate-500 hover:text-orange-600 hover:bg-orange-50"
                              title={entryCount <= 1 ? 'Edit Entry (Allowed before approval)' : 'Open Card to Edit Individual Entries'}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDelete(exp.id);
                              }}
                              className="h-7 w-7 p-0 text-slate-400 hover:text-rose-600"
                              title="Delete Entire Card"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        ) : (
                          <span className="inline-flex items-center justify-end text-slate-300" title="Locked after review">
                            <Lock className="h-3.5 w-3.5" />
                          </span>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                  );
                })}
              </TableBody>
                </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* ================= NEW CLAIM DIALOG (Step 1: Choose Type -> Step 2: Form) ================= */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold flex items-center gap-2">
              <Receipt className="h-5 w-5 text-orange-600" />
              {editingExpense
                ? `Edit ${claimType === 'local' ? 'Local' : claimType === 'others' ? 'Others' : 'Outstation'} Claim`
                : claimType === null
                ? 'New Expense Claim'
                : claimType === 'local'
                ? 'Local Travel Claim'
                : claimType === 'others'
                ? 'Others Expense Claim'
                : 'Outstation Tour Claim'}
            </DialogTitle>
            <DialogDescription>
              {editingExpense
                ? 'You can review and update your claim details and bills before approval.'
                : claimType === null
                ? 'Choose whether this is a Local Travel, Outstation Tour, or Others expense claim.'
                : claimType === 'local'
                ? 'Enter travel details and distance in kilometers (KM) for intra-city local travel via Bike, Car, or Cab/Auto.'
                : claimType === 'others'
                ? 'Submit miscellaneous or other expenses directly to HR for instant approval.'
                : 'Add multi-day outstation tour expenses, bills (optional), and custom expense items.'}
            </DialogDescription>
          </DialogHeader>

          {claimType === null ? (
            /* ================= STEP 1: CHOOSE LOCAL VS OUTSTATION VS OTHERS ================= */
            <div className="space-y-3 py-2">
              <p className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                Step 1: Select Claim Type
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => setClaimType('local')}
                  className="group p-4 rounded-2xl text-left border-2 border-orange-200 bg-gradient-to-br from-orange-50 to-amber-50/60 hover:border-orange-500 hover:shadow-md transition-all"
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="p-2.5 rounded-xl bg-orange-600 text-white shadow-sm">
                      <Bike className="h-5 w-5" />
                    </div>
                    <ChevronRight className="h-5 w-5 text-orange-500 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                  <div className="font-bold text-base text-slate-900">Local Travel</div>
                  <p className="text-xs text-slate-600 mt-1">
                    Intra-city travel via Bike, Car, or Cab/Auto based on HR-approved per-KM reimbursement rates.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setClaimType('outstation')}
                  className="group p-4 rounded-2xl text-left border-2 border-indigo-200 bg-gradient-to-br from-indigo-50 to-blue-50/60 hover:border-indigo-500 hover:shadow-md transition-all"
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="p-2.5 rounded-xl bg-indigo-600 text-white shadow-sm">
                      <Plane className="h-5 w-5" />
                    </div>
                    <ChevronRight className="h-5 w-5 text-indigo-500 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                  <div className="font-bold text-base text-slate-900">Outstation Tour</div>
                  <p className="text-xs text-slate-600 mt-1">
                    Travel tickets, hotel stay, food &amp; meals, laundry, and custom expense categories for business trips.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setClaimType('others')}
                  className="group p-4 rounded-2xl text-left border-2 border-emerald-200 bg-gradient-to-br from-emerald-50 to-teal-50/60 hover:border-emerald-500 hover:shadow-md transition-all"
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="p-2.5 rounded-xl bg-emerald-600 text-white shadow-sm">
                      <Receipt className="h-5 w-5" />
                    </div>
                    <ChevronRight className="h-5 w-5 text-emerald-500 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                  <div className="font-bold text-base text-slate-900">Others</div>
                  <p className="text-xs text-slate-600 mt-1">
                    Miscellaneous bills, stationery, client lunch, parking, or other expenses submitted directly for approval.
                  </p>
                </button>
              </div>

              <DialogFooter className="pt-2">
                <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                  Cancel
                </Button>
              </DialogFooter>
            </div>
          ) : (
            /* ================= STEP 2: ONLY SELECTED CLAIM TYPE FORM ================= */
            <form onSubmit={handleSubmitClaim} className="space-y-4 pt-1">
              <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                {!editingExpense && !targetCardForAddon ? (
                  <button
                    type="button"
                    onClick={() => setClaimType(null)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:text-orange-600 transition-colors"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Change Type
                  </button>
                ) : editingExpense ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-700">
                    <Pencil className="h-3.5 w-3.5" /> Editing Entry in Monthly Card
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-orange-700">
                    <Plus className="h-3.5 w-3.5" /> Adding Addon Entry to Monthly Card
                  </span>
                )}
                <Badge
                  className={
                    claimType === 'local'
                      ? 'bg-orange-100 text-orange-800 border-orange-200'
                      : claimType === 'others'
                      ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                      : 'bg-indigo-100 text-indigo-800 border-indigo-200'
                  }
                >
                  {claimType === 'local' ? 'Local Travel' : claimType === 'others' ? 'Others' : 'Outstation Tour'}
                </Badge>
              </div>

              {!editingExpense && claimType === 'local' && (() => {
                const openDraft = findOpenDraftCard('travel_km', localDate);
                if (!openDraft) return null;
                const existingCount = getNormalizedEntries(openDraft).length;
                return (
                  <div className="px-3 py-2 rounded-xl bg-orange-50/90 border border-orange-200 text-xs text-orange-900 flex items-center justify-between gap-2">
                    <span>
                      This entry will be added to this month's existing{' '}
                      <strong>Local Monthly Card</strong>{' '}
                      ({existingCount} entries already saved).
                    </span>
                    <Badge className="bg-white text-orange-700 border-orange-300 shrink-0 font-bold">
                      ₹{Number(openDraft.amount || 0).toLocaleString('en-IN')}
                    </Badge>
                  </div>
                );
              })()}

              {/* ================= OPTION 1: LOCAL ================= */}
              {claimType === 'local' && (
              <div className="space-y-4">
                {/* 3 Vehicle Options with HR Rates */}
                <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-xl space-y-2.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-bold text-amber-950 uppercase tracking-wider">
                      Vehicle Type *
                    </Label>
                    <div className="text-right">
                      {localVehicle === 'auto' ? (
                        <span className="text-xs font-bold text-amber-950">Direct Fare Entry</span>
                      ) : (
                        <>
                          <span className="text-[11px] font-medium text-amber-800">HR Approved Rate: </span>
                          <span className="text-sm font-extrabold text-amber-950">₹{currentLocalRate.toFixed(2)} / KM</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setLocalVehicle('bike')}
                      className={`p-2.5 rounded-lg text-xs font-bold flex flex-col items-center justify-center gap-1 border transition-all ${
                        localVehicle === 'bike'
                          ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                          : 'bg-white text-slate-700 border-amber-200 hover:bg-amber-100/50'
                      }`}
                    >
                      <Bike className="h-5 w-5" />
                      <span>Bike</span>
                      <span className={`text-[10px] ${localVehicle === 'bike' ? 'text-amber-100' : 'text-slate-500'}`}>
                        ₹{(vehicleRates.bike || 3.50).toFixed(2)}/KM
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setLocalVehicle('car')}
                      className={`p-2.5 rounded-lg text-xs font-bold flex flex-col items-center justify-center gap-1 border transition-all ${
                        localVehicle === 'car'
                          ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                          : 'bg-white text-slate-700 border-amber-200 hover:bg-amber-100/50'
                      }`}
                    >
                      <Car className="h-5 w-5" />
                      <span>Car</span>
                      <span className={`text-[10px] ${localVehicle === 'car' ? 'text-amber-100' : 'text-slate-500'}`}>
                        ₹{(vehicleRates.car || 8.00).toFixed(2)}/KM
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setLocalVehicle('auto')}
                      className={`p-2.5 rounded-lg text-xs font-bold flex flex-col items-center justify-center gap-1 border transition-all ${
                        localVehicle === 'auto'
                          ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                          : 'bg-white text-slate-700 border-amber-200 hover:bg-amber-100/50'
                      }`}
                    >
                      <Bus className="h-5 w-5" />
                      <span className="leading-tight text-center">Public Transport</span>
                      <span className={`text-[10px] ${localVehicle === 'auto' ? 'text-amber-100' : 'text-slate-500'}`}>
                        Direct Fare (₹)
                      </span>
                    </button>
                  </div>

                  {localVehicle === 'auto' && (
                    <div className="pt-2 border-t border-amber-200/70 space-y-2">
                      <Label className="text-xs font-bold text-amber-950">
                        Which Transport Mode? *
                      </Label>
                      <div className="flex flex-wrap gap-1.5">
                        {['Cab', 'Auto', 'Bus', 'Metro', 'Train', 'Other'].map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setLocalTransportMode(mode)}
                            className={`px-3 py-1 rounded-full text-xs font-semibold border transition-all ${
                              localTransportMode === mode
                                ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                                : 'bg-white text-slate-700 border-amber-200 hover:bg-amber-100/60'
                            }`}
                          >
                            {mode}
                          </button>
                        ))}
                      </div>
                      {localTransportMode === 'Other' && (
                        <Input
                          placeholder="Enter transport mode (e.g. Ferry, E-Rickshaw)"
                          value={localTransportModeOther}
                          onChange={(e) => setLocalTransportModeOther(e.target.value)}
                          required
                          className="h-8 text-xs bg-white"
                        />
                      )}
                    </div>
                  )}
                </div>

                <div className={`grid gap-3 ${localVehicle === 'auto' ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2'}`}>
                  <div>
                    <Label className="text-xs font-semibold">Travel Date *</Label>
                    <Input
                      type="date"
                      value={localDate}
                      max={format(new Date(), 'yyyy-MM-dd')}
                      onChange={(e) => setLocalDate(e.target.value)}
                      required
                      className="mt-1 h-9 text-xs"
                    />
                  </div>
                  {localVehicle === 'auto' && (
                    <div>
                      <Label className="text-xs font-semibold">Fare Amount (₹) *</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min="1"
                        placeholder="e.g. 150"
                        value={localFare}
                        onChange={(e) => setLocalFare(e.target.value)}
                        required
                        className="mt-1 h-9 text-xs font-bold"
                      />
                    </div>
                  )}
                  <div>
                    <Label className="text-xs font-semibold">
                      Distance Traveled (KM) {localVehicle === 'auto' ? '(Optional)' : '*'}
                    </Label>
                    <Input
                      type="number"
                      step="0.1"
                      min={localVehicle === 'auto' ? '0' : '0.1'}
                      placeholder="e.g. 24.5"
                      value={localKM}
                      onChange={(e) => setLocalKM(e.target.value)}
                      required={localVehicle !== 'auto'}
                      className="mt-1 h-9 text-xs font-bold"
                    />
                  </div>
                </div>

                {/* Auto Calculated / Direct Fare Preview Card */}
                {localVehicle === 'auto' ? (
                  parsedLocalFare > 0 && (
                    <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between">
                      <div className="text-xs text-emerald-800">
                        <span>
                          Public Transport ({localTransportMode === 'Other' ? (localTransportModeOther.trim() || 'Other') : localTransportMode})
                          {parsedLocalKM > 0 ? ` • ${parsedLocalKM} KM` : ''}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-[11px] text-emerald-700 block">Total Claim Amount</span>
                        <span className="text-lg font-bold text-emerald-800">₹{calculatedLocalAmount.toFixed(2)}</span>
                      </div>
                    </div>
                  )
                ) : (
                  parsedLocalKM > 0 && (
                    <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between">
                      <div className="text-xs text-emerald-800">
                        <span>Calculation: <b>{parsedLocalKM} KM</b> × <b>₹{currentLocalRate.toFixed(2)}</b></span>
                      </div>
                      <div className="text-right">
                        <span className="text-[11px] text-emerald-700 block">Total Claim Amount</span>
                        <span className="text-lg font-bold text-emerald-800">₹{calculatedLocalAmount.toFixed(2)}</span>
                      </div>
                    </div>
                  )
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs font-semibold">From Location</Label>
                    <Input
                      placeholder="e.g. Office / Client A"
                      value={localFrom}
                      onChange={(e) => setLocalFrom(e.target.value)}
                      className="mt-1 h-9 text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-semibold">To Location</Label>
                    <Input
                      placeholder="e.g. Client Site B"
                      value={localTo}
                      onChange={(e) => setLocalTo(e.target.value)}
                      className="mt-1 h-9 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <Label className="text-xs font-semibold">Trip Purpose / Client Note</Label>
                  <Input
                    placeholder="e.g. Client visit, product delivery, meeting"
                    value={localPurpose}
                    onChange={(e) => setLocalPurpose(e.target.value)}
                    className="mt-1 h-9 text-xs"
                  />
                </div>

                {/* Optional Multi-File Receipt Upload for Local */}
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                  {renderMultiReceiptField({
                    label: localVehicle === 'auto' ? 'Upload Bill(s) (Optional)' : 'Upload Fuel Bill / Toll Slip(s) (Optional)',
                    fieldKey: 'local',
                    existingUrls: existingLocalReceiptUrls,
                    newFiles: localReceiptFiles,
                    onRemoveExisting: (url) => setExistingLocalReceiptUrls((prev) => prev.filter((u) => u !== url)),
                    onAddFiles: (files) => setLocalReceiptFiles((prev) => [...prev, ...files]),
                    onRemoveNew: (idx) => setLocalReceiptFiles((prev) => prev.filter((_, i) => i !== idx)),
                  })}
                </div>
              </div>
            )}

            {/* ================= OPTION 2: OUTSTATION ================= */}
            {claimType === 'outstation' && (
              <div className="space-y-4">
                {/* Outstation Trip Header */}
                <div className="p-3.5 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-3">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-bold text-indigo-950 uppercase tracking-wider flex items-center gap-1.5">
                      <Plane className="h-4 w-4 text-indigo-600" /> Outstation Trip Details
                    </Label>
                    <Badge className="bg-indigo-600 text-white font-bold text-xs">
                      {tripDays} {tripDays === 1 ? 'Day' : 'Days'} Trip
                    </Badge>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label className="text-xs font-semibold text-slate-700">From City *</Label>
                      <Input
                        placeholder="e.g. Bhopal / Indore"
                        value={outFromCity}
                        onChange={(e) => setOutFromCity(e.target.value)}
                        required
                        className="mt-1 h-9 text-xs bg-white"
                      />
                    </div>
                    <div>
                      <Label className="text-xs font-semibold text-slate-700">Destination City *</Label>
                      <Input
                        placeholder="e.g. Mumbai / Delhi"
                        value={outToCity}
                        onChange={(e) => setOutToCity(e.target.value)}
                        required
                        className="mt-1 h-9 text-xs bg-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <Label className="text-xs font-semibold text-slate-700">Start Date *</Label>
                      <Input
                        type="date"
                        value={outStartDate}
                        onChange={(e) => {
                          const newStart = e.target.value;
                          const nextEnd = newStart && outEndDate < newStart ? newStart : outEndDate;
                          syncDatesFromPickers(newStart, nextEnd);
                        }}
                        required
                        className="mt-1 h-9 text-xs bg-white"
                      />
                    </div>
                    <div>
                      <Label className="text-xs font-semibold text-slate-700">End Date *</Label>
                      <Input
                        type="date"
                        value={outEndDate}
                        min={outStartDate}
                        onChange={(e) => {
                          const newEnd = e.target.value;
                          syncDatesFromPickers(outStartDate, newEnd);
                        }}
                        required
                        className="mt-1 h-9 text-xs bg-white"
                      />
                    </div>
                    <div>
                      <Label className="text-xs font-semibold text-slate-700">Trip Days *</Label>
                      <Input
                        type="text"
                        inputMode="numeric"
                        placeholder="e.g. 5"
                        value={tripDaysInput}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => handleTripDaysChange(e.target.value)}
                        onBlur={() => {
                          const parsed = parseInt(tripDaysInput, 10);
                          if (!tripDaysInput || isNaN(parsed) || parsed < 1) {
                            setTripDaysInput(String(tripDays));
                          }
                        }}
                        className="mt-1 h-9 text-xs font-bold bg-white text-indigo-800"
                      />
                    </div>
                  </div>

                  {/* Quick Multi-Day Selection Pills */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="text-[11px] font-semibold text-indigo-900 mr-1">Quick Days:</span>
                    {[1, 2, 3, 5, 7, 10, 15].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => handleTripDaysChange(String(d))}
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold border transition-all ${
                          tripDays === d
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                            : 'bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-100'
                        }`}
                      >
                        {d} {d === 1 ? 'Day' : 'Days'}
                      </button>
                    ))}
                  </div>

                  <div>
                    <Label className="text-xs font-semibold text-slate-700">Tour Purpose / Note</Label>
                    <Input
                      placeholder="e.g. Client meetings, branch technical audit, exhibition"
                      value={outPurpose}
                      onChange={(e) => setOutPurpose(e.target.value)}
                      className="mt-1 h-9 text-xs bg-white"
                    />
                  </div>
                </div>

                {/* Sub-Card 1: Travel Fare */}
                <div className="p-3.5 border border-slate-200 rounded-xl space-y-3 bg-white">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Plane className="h-4 w-4 text-blue-600" />
                      <span className="font-bold text-xs text-slate-800">1. Travel Fare / Tickets</span>
                    </div>
                    <span className="text-[11px] text-slate-400 font-medium">Receipt upload is optional</span>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <Label className="text-[11px] text-slate-600">Mode</Label>
                      <select
                        value={travelMode}
                        onChange={(e) => setTravelMode(e.target.value)}
                        className="mt-1 flex h-8 w-full rounded-md border border-input bg-background px-2 py-1 text-xs shadow-sm focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium"
                      >
                        <option value="Train">Train</option>
                        <option value="Flight">Flight</option>
                        <option value="Bus">Bus</option>
                        <option value="Intercity Cab">Intercity Cab</option>
                        <option value="Personal Car">Personal Car</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>

                    <div>
                      <Label className="text-[11px] text-slate-600">Ticket / PNR No.</Label>
                      <Input
                        placeholder="PNR / Ticket Ref"
                        value={travelBookingRef}
                        onChange={(e) => setTravelBookingRef(e.target.value)}
                        className="mt-1 h-8 text-xs"
                      />
                    </div>

                    <div>
                      <Label className="text-[11px] text-slate-600">Amount (₹)</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={travelAmount}
                        onChange={(e) => setTravelAmount(e.target.value)}
                        className="mt-1 h-8 text-xs font-bold"
                      />
                    </div>
                  </div>

                  {renderMultiReceiptField({
                    label: 'Travel Ticket / Bill(s) (Optional)',
                    fieldKey: 'travel',
                    existingUrls: existingTravelReceiptUrls,
                    newFiles: travelBillFiles,
                    onRemoveExisting: (url) => setExistingTravelReceiptUrls((prev) => prev.filter((u) => u !== url)),
                    onAddFiles: (files) => setTravelBillFiles((prev) => [...prev, ...files]),
                    onRemoveNew: (idx) => setTravelBillFiles((prev) => prev.filter((_, i) => i !== idx)),
                  })}
                </div>

                {/* Sub-Card 2: Hotel / Stay */}
                <div className="p-3.5 border border-slate-200 rounded-xl space-y-3 bg-white">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Hotel className="h-4 w-4 text-purple-600" />
                      <span className="font-bold text-xs text-slate-800">2. Hotel / Lodging</span>
                    </div>
                    <span className="text-[11px] text-slate-400 font-medium">Receipt upload is optional</span>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <Label className="text-[11px] text-slate-600">Hotel Name</Label>
                      <Input
                        placeholder="e.g. Hotel Grand"
                        value={hotelName}
                        onChange={(e) => setHotelName(e.target.value)}
                        className="mt-1 h-8 text-xs"
                      />
                    </div>

                    <div>
                      <Label className="text-[11px] text-slate-600">Nights</Label>
                      <Input
                        type="number"
                        min="1"
                        placeholder="1"
                        value={hotelNights}
                        onChange={(e) => setHotelNights(e.target.value)}
                        className="mt-1 h-8 text-xs"
                      />
                    </div>

                    <div>
                      <Label className="text-[11px] text-slate-600">Total Hotel Bill (₹)</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={hotelAmount}
                        onChange={(e) => setHotelAmount(e.target.value)}
                        className="mt-1 h-8 text-xs font-bold"
                      />
                    </div>
                  </div>

                  {renderMultiReceiptField({
                    label: 'Hotel Invoice / Receipt(s) (Optional)',
                    fieldKey: 'hotel',
                    existingUrls: existingHotelReceiptUrls,
                    newFiles: hotelBillFiles,
                    onRemoveExisting: (url) => setExistingHotelReceiptUrls((prev) => prev.filter((u) => u !== url)),
                    onAddFiles: (files) => setHotelBillFiles((prev) => [...prev, ...files]),
                    onRemoveNew: (idx) => setHotelBillFiles((prev) => prev.filter((_, i) => i !== idx)),
                  })}
                </div>

                {/* Sub-Card 3: Food / Meals */}
                <div className="p-3.5 border border-slate-200 rounded-xl space-y-3 bg-white">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Utensils className="h-4 w-4 text-emerald-600" />
                      <span className="font-bold text-xs text-slate-800">3. Food / Meals</span>
                    </div>
                    <span className="text-[11px] text-slate-400 font-medium">Receipt upload is optional</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-[11px] text-slate-600">Details (Breakfast, Lunch, Dinner)</Label>
                      <Input
                        placeholder="e.g. Tour meals & client lunch"
                        value={foodDesc}
                        onChange={(e) => setFoodDesc(e.target.value)}
                        className="mt-1 h-8 text-xs"
                      />
                    </div>

                    <div>
                      <Label className="text-[11px] text-slate-600">Total Food Amount (₹)</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={foodAmount}
                        onChange={(e) => setFoodAmount(e.target.value)}
                        className="mt-1 h-8 text-xs font-bold"
                      />
                    </div>
                  </div>

                  {renderMultiReceiptField({
                    label: 'Food Bills / Restaurant Slips (Optional)',
                    fieldKey: 'food',
                    existingUrls: existingFoodReceiptUrls,
                    newFiles: foodBillFiles,
                    onRemoveExisting: (url) => setExistingFoodReceiptUrls((prev) => prev.filter((u) => u !== url)),
                    onAddFiles: (files) => setFoodBillFiles((prev) => [...prev, ...files]),
                    onRemoveNew: (idx) => setFoodBillFiles((prev) => prev.filter((_, i) => i !== idx)),
                  })}
                </div>

                {/* Sub-Card 4: Other - Laundry & Other Expenses */}
                <div className="p-3.5 border border-slate-200 rounded-xl space-y-3 bg-white">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Shirt className="h-4 w-4 text-cyan-600" />
                      <span className="font-bold text-xs text-slate-800">4. Other (Laundry & Miscellaneous)</span>
                    </div>
                    <span className="text-[11px] text-slate-400 font-medium">Receipt upload is optional</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-[11px] text-slate-600">Description (Laundry, local auto, toll, etc.)</Label>
                      <Input
                        placeholder="e.g. Laundry, local taxi, station auto, tolls"
                        value={otherDesc}
                        onChange={(e) => setOtherDesc(e.target.value)}
                        className="mt-1 h-8 text-xs"
                      />
                    </div>

                    <div>
                      <Label className="text-[11px] text-slate-600">Total Other Amount (₹)</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={otherAmount}
                        onChange={(e) => setOtherAmount(e.target.value)}
                        className="mt-1 h-8 text-xs font-bold"
                      />
                    </div>
                  </div>

                  {renderMultiReceiptField({
                    label: 'Other Bills / Laundry Slips (Optional)',
                    fieldKey: 'other',
                    existingUrls: existingOtherReceiptUrls,
                    newFiles: otherBillFiles,
                    onRemoveExisting: (url) => setExistingOtherReceiptUrls((prev) => prev.filter((u) => u !== url)),
                    onAddFiles: (files) => setOtherBillFiles((prev) => [...prev, ...files]),
                    onRemoveNew: (idx) => setOtherBillFiles((prev) => prev.filter((_, i) => i !== idx)),
                  })}
                </div>

                {/* Sub-Card 5: Create New Expense Option */}
                <div className="p-3.5 border-2 border-dashed border-orange-200 bg-orange-50/40 rounded-xl space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <FolderPlus className="h-4 w-4 text-orange-600 shrink-0" />
                      <div>
                        <span className="font-bold text-xs text-slate-800 block">
                          5. Create New Option (Custom Expense)
                        </span>
                        <span className="text-[11px] text-slate-500">
                          Add any other expense category (e.g. Client Gift, Wi-Fi, Porter, Medical, etc.)
                        </span>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={addCustomOutstationItem}
                      className="h-8 text-xs px-2.5 gap-1 border-orange-300 bg-white text-orange-700 hover:bg-orange-100 font-bold shrink-0"
                    >
                      <Plus className="h-3.5 w-3.5" /> Create New
                    </Button>
                  </div>

                  {customItems.length > 0 && (
                    <div className="space-y-3 pt-1">
                      {customItems.map((cItem, idx) => (
                        <div key={cItem.id} className="p-3 bg-white border border-orange-200 rounded-xl space-y-2.5 shadow-xs">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-orange-700 flex items-center gap-1">
                              <Tag className="h-3 w-3" /> Custom Option #{idx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() => removeCustomOutstationItem(cItem.id)}
                              className="text-slate-400 hover:text-rose-600 p-0.5"
                              title="Remove option"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <Label className="text-[11px] text-slate-600">Option Name *</Label>
                              <Input
                                placeholder="e.g. Client Gift, Wi-Fi, Parking"
                                value={cItem.name}
                                onChange={(e) => updateCustomOutstationItem(cItem.id, { name: e.target.value })}
                                className="mt-1 h-8 text-xs font-semibold"
                              />
                            </div>
                            <div>
                              <Label className="text-[11px] text-slate-600">Amount (₹) *</Label>
                              <Input
                                type="number"
                                step="0.01"
                                min="0"
                                placeholder="0.00"
                                value={cItem.amount}
                                onChange={(e) => updateCustomOutstationItem(cItem.id, { amount: e.target.value })}
                                className="mt-1 h-8 text-xs font-bold"
                              />
                            </div>
                          </div>

                          <div>
                            <Label className="text-[11px] text-slate-600">Note / Details (Optional)</Label>
                            <Input
                              placeholder="Any details for HR approval..."
                              value={cItem.description}
                              onChange={(e) => updateCustomOutstationItem(cItem.id, { description: e.target.value })}
                              className="mt-1 h-8 text-xs"
                            />
                          </div>

                          {renderMultiReceiptField({
                            label: `${cItem.name.trim() || `Custom Option #${idx + 1}`} — Bill / Receipt(s) (Optional)`,
                            fieldKey: 'custom',
                            existingUrls: cItem.existingReceiptUrls,
                            newFiles: cItem.files,
                            onRemoveExisting: (url) =>
                              updateCustomOutstationItem(cItem.id, {
                                existingReceiptUrls: cItem.existingReceiptUrls.filter((u) => u !== url),
                              }),
                            onAddFiles: (files) =>
                              updateCustomOutstationItem(cItem.id, {
                                files: [...cItem.files, ...files],
                              }),
                            onRemoveNew: (fIdx) =>
                              updateCustomOutstationItem(cItem.id, {
                                files: cItem.files.filter((_, i) => i !== fIdx),
                              }),
                          })}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Real-time Outstation Summary Card */}
                <div className="p-4 bg-gradient-to-r from-indigo-50 to-emerald-50 border border-indigo-200 rounded-xl space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-xs font-semibold text-indigo-900 block">Outstation Tour Total Claim</span>
                      <span className="text-[11px] text-slate-500">
                        {outFromCity || 'Start'} → {outToCity || 'End'} ({tripDays} Days)
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-xl font-extrabold text-indigo-950">₹{calculatedOutstationGross.toLocaleString('en-IN')}</span>
                    </div>
                  </div>

                  {/* Micro Breakdown Pills */}
                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-indigo-100 text-[10px]">
                    {valTravel > 0 && <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-medium">Travel: ₹{valTravel}</span>}
                    {valHotel > 0 && <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 font-medium">Hotel: ₹{valHotel}</span>}
                    {valFood > 0 && <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-medium">Food: ₹{valFood}</span>}
                    {valOther > 0 && <span className="px-2 py-0.5 rounded-full bg-cyan-100 text-cyan-800 font-medium">Other: ₹{valOther}</span>}
                    {customItems.map((c) => {
                      const amt = parseFloat(c.amount) || 0;
                      return amt > 0 ? (
                        <span key={c.id} className="px-2 py-0.5 rounded-full bg-orange-100 text-orange-800 font-medium">
                          {c.name || 'Custom'}: ₹{amt}
                        </span>
                      ) : null;
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* ================= OPTION 3: OTHERS (MULTIPLE ENTRIES, DIRECT SUBMISSION) ================= */}
            {claimType === 'others' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Expense Entries ({othersEntries.length})
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={addOtherEntry}
                    className="h-8 text-xs gap-1.5 border-emerald-300 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 font-semibold"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Another Entry
                  </Button>
                </div>

                <div className="space-y-3">
                  {othersEntries.map((entry, idx) => (
                    <div
                      key={entry.id}
                      className="p-3.5 rounded-xl border border-emerald-200/80 bg-emerald-50/30 space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-[11px] font-bold">
                          Entry #{idx + 1}
                        </Badge>
                        {othersEntries.length > 1 && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => removeOtherEntry(entry.id)}
                            className="h-7 px-2 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 gap-1"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Remove
                          </Button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <Label className="text-xs font-semibold text-slate-700">Expense Title / Category *</Label>
                          <Input
                            placeholder="e.g. Stationery, Client Lunch, Parking"
                            value={entry.title}
                            onChange={(e) => updateOtherEntry(entry.id, { title: e.target.value })}
                            required
                            className="mt-1 bg-white h-9 text-xs"
                          />
                        </div>
                        <div>
                          <Label className="text-xs font-semibold text-slate-700">Expense Date *</Label>
                          <Input
                            type="date"
                            value={entry.date}
                            max={format(new Date(), 'yyyy-MM-dd')}
                            onChange={(e) => updateOtherEntry(entry.id, { date: e.target.value })}
                            required
                            className="mt-1 bg-white h-9 text-xs"
                          />
                        </div>
                        <div>
                          <Label className="text-xs font-semibold text-slate-700">Amount (₹) *</Label>
                          <Input
                            type="number"
                            min="1"
                            step="0.01"
                            placeholder="e.g. 450"
                            value={entry.amount}
                            onChange={(e) => updateOtherEntry(entry.id, { amount: e.target.value })}
                            required
                            className="mt-1 bg-white h-9 text-xs font-bold"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <Label className="text-xs font-semibold text-slate-700">Description / Notes</Label>
                          <Input
                            placeholder="Add details or reason for this expense..."
                            value={entry.description}
                            onChange={(e) => updateOtherEntry(entry.id, { description: e.target.value })}
                            className="mt-1 bg-white h-9 text-xs"
                          />
                        </div>
                        <div>
                          {renderMultiReceiptField({
                            label: `Entry #${idx + 1} (${entry.title.trim() || 'Bill'}) — Receipt(s) (Optional)`,
                            fieldKey: 'manual',
                            existingUrls: entry.existingReceiptUrls,
                            newFiles: entry.files,
                            onRemoveExisting: (url) =>
                              updateOtherEntry(entry.id, {
                                existingReceiptUrls: entry.existingReceiptUrls.filter((u) => u !== url),
                              }),
                            onAddFiles: (files) =>
                              updateOtherEntry(entry.id, {
                                files: [...entry.files, ...files],
                              }),
                            onRemoveNew: (fIdx) =>
                              updateOtherEntry(entry.id, {
                                files: entry.files.filter((_, i) => i !== fIdx),
                              }),
                          })}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Live Total Summary */}
                <div className="p-3.5 bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-200 rounded-xl flex items-center justify-between">
                  <div>
                    <span className="text-xs font-semibold text-emerald-950 block">Total Others Claim</span>
                    <span className="text-[11px] text-emerald-700">
                      {othersEntries.length} {othersEntries.length === 1 ? 'entry' : 'entries'} • Direct submission for approval
                    </span>
                  </div>
                  <span className="text-xl font-extrabold text-emerald-900">
                    ₹{calculatedOthersTotal.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
            )}

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={submitting}
                className="bg-orange-600 hover:bg-orange-700 text-white font-semibold"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" /> {editingExpense ? 'Updating Entry...' : (claimType === 'outstation' || claimType === 'others') ? 'Submitting for Approval...' : 'Adding to Card...'}
                  </>
                ) : editingExpense ? (
                  'Save Entry Changes'
                ) : (claimType === 'outstation' || claimType === 'others') ? (
                  'Submit for Approval'
                ) : findOpenDraftCard('travel_km', localDate) ? (
                  'Add Entry to Monthly Local Card'
                ) : (
                  'Create Monthly Local Card (Draft)'
                )}
              </Button>
            </DialogFooter>
          </form>
          )}
        </DialogContent>
      </Dialog>

      {/* ================= UNIFIED EXPENSE DETAIL & HISTORY MODAL ================= */}
      <Dialog open={!!selectedDetailRecord} onOpenChange={(open) => !open && setSelectedDetailRecord(null)}>
        <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2 text-slate-900">
              {selectedDetailRecord?.expense_type === 'outstation' ? (
                <Plane className="h-5 w-5 text-indigo-600" />
              ) : selectedDetailRecord?.expense_type === 'travel_km' ? (
                <Bike className="h-5 w-5 text-amber-600" />
              ) : (
                <Receipt className="h-5 w-5 text-orange-600" />
              )}
              {selectedDetailRecord?.expense_type === 'outstation'
                ? (getNormalizedEntries(selectedDetailRecord).length > 1 ? 'Outstation Monthly Card & History' : 'Outstation Expense & History')
                : selectedDetailRecord?.expense_type === 'travel_km'
                ? 'Local Monthly Card & History'
                : 'Expense Claim Details & History'}
            </DialogTitle>
            <DialogDescription>
              {selectedDetailRecord && (() => {
                const count = getNormalizedEntries(selectedDetailRecord).length;
                if (selectedDetailRecord.expense_type === 'outstation') {
                  return count > 1
                    ? `${count} Outstation trips combined in this monthly card`
                    : `${selectedDetailRecord?.travel_from || ''} → ${selectedDetailRecord?.travel_to || ''}${
                        selectedDetailRecord?.outstation_details?.trip_days
                          ? ` (${selectedDetailRecord.outstation_details.trip_days} Days)`
                          : ''
                      }`;
                }
                if (selectedDetailRecord.expense_type === 'travel_km') {
                  return count > 1
                    ? `${count} Daily local travel entries in this monthly card • Total ${selectedDetailRecord.distance_km} KM`
                    : selectedDetailRecord.category_name;
                }
                return selectedDetailRecord.category_name;
              })()}
            </DialogDescription>
          </DialogHeader>

          {selectedDetailRecord && (() => {
            const modalEntries = getNormalizedEntries(selectedDetailRecord);
            const isEditable = canEditExpense(selectedDetailRecord);
            return (
            <div className="space-y-4 pt-1">
              {/* Tracking Number & Overview Banner */}
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="col-span-2 sm:col-span-3 flex items-center justify-between gap-2 pb-2 border-b border-slate-200 flex-wrap">
                  <span className="text-slate-500 font-medium flex items-center gap-1">
                    <Hash className="h-3.5 w-3.5 text-orange-600" /> Claim Tracking No.
                  </span>
                  <div className="flex items-center gap-2">
                    {selectedDetailRecord.claim_number ? (
                      <Badge className="bg-slate-900 text-white hover:bg-slate-900 font-mono text-xs px-2.5 py-0.5 tracking-wider">
                        #{selectedDetailRecord.claim_number}
                      </Badge>
                    ) : (
                      <span className="text-[11px] font-medium text-orange-600 italic">
                        Draft — Generated upon submission to HR
                      </span>
                    )}
                    {selectedDetailRecord.status === 'draft' && selectedDetailRecord.expense_type === 'travel_km' && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => openAddEntryToCard(selectedDetailRecord)}
                        className="h-7 text-xs px-2.5 gap-1 bg-orange-600 hover:bg-orange-700 text-white font-semibold"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add Entry
                      </Button>
                    )}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500 block">Card Month / Latest Date:</span>
                  <span className="font-semibold text-slate-800">
                    {format(parseISO(selectedDetailRecord.expense_date), 'dd MMM yyyy')}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Entries Inside Card:</span>
                  <span className="font-semibold text-slate-800">
                    {modalEntries.length} {selectedDetailRecord.expense_type === 'outstation' ? (modalEntries.length === 1 ? 'Trip' : 'Trips') : (modalEntries.length === 1 ? 'Entry' : 'Entries')}
                    {selectedDetailRecord.expense_type === 'travel_km' ? ` (${selectedDetailRecord.distance_km} KM)` : ''}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Current Status:</span>
                  <div className="mt-0.5">{getStatusBadge(selectedDetailRecord.status)}</div>
                </div>
                {selectedDetailRecord.rejection_reason && (
                  <div className="col-span-2 sm:col-span-3 p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
                    Rejection Reason: {selectedDetailRecord.rejection_reason}
                  </div>
                )}
              </div>

              {/* Daily Local / Manual Entries List */}
              {selectedDetailRecord.expense_type !== 'outstation' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                      {selectedDetailRecord.expense_type === 'travel_km' ? `Local Daily Entries (${modalEntries.length})` : `Expense Entries (${modalEntries.length})`}
                    </h4>
                    {selectedDetailRecord.status === 'draft' && selectedDetailRecord.expense_type === 'travel_km' && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openAddEntryToCard(selectedDetailRecord)}
                        className="h-7 text-xs px-2.5 gap-1 border-orange-300 text-orange-700 bg-orange-50 hover:bg-orange-100 font-semibold"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add Another Day Entry
                      </Button>
                    )}
                  </div>

                  {modalEntries.map((entry: any, idx: number) => {
                    const vLabel =
                      entry.vehicle_type === 'car'
                        ? 'Car'
                        : entry.vehicle_type === 'auto'
                        ? 'Public Transport'
                        : 'Bike';
                    return (
                      <div key={entry.id || idx} className="p-3 border border-slate-200 rounded-xl bg-white space-y-2 text-xs shadow-xs">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Badge className="bg-amber-50 text-amber-800 border-amber-200 font-bold text-[10px]">
                              #{idx + 1} • {entry.expense_date ? format(parseISO(entry.expense_date), 'dd MMM yyyy') : ''}
                            </Badge>
                            {selectedDetailRecord.expense_type === 'travel_km' ? (
                              <span className="font-semibold text-slate-800">
                                {entry.vehicle_type === 'auto'
                                  ? `${vLabel}${entry.transport_mode ? ` (${entry.transport_mode})` : ''}${entry.distance_km ? ` • ${entry.distance_km} KM` : ' • Direct Fare'}`
                                  : `${vLabel} • ${entry.distance_km || 0} KM @ ₹${entry.rate_per_km || 0}/KM`}
                              </span>
                            ) : (
                              <span className="font-semibold text-slate-800">
                                {entry.title || entry.category_name || selectedDetailRecord.category_name}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-sm text-slate-900 mr-1">
                              ₹{Number(entry.amount || 0).toLocaleString('en-IN')}
                            </span>
                            {(() => {
                              const eUrls = extractReceiptUrls(entry, modalEntries.length === 1 ? selectedDetailRecord.receipt_url : null);
                              if (eUrls.length === 0) return null;
                              return (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openClaimReceipts(selectedDetailRecord, eUrls[0], selectedDetailRecord.expense_type === 'travel_km' ? 'local' : 'manual', idx)}
                                  className="h-7 text-[11px] px-2 gap-1 text-orange-700 border-orange-200"
                                >
                                  <Eye className="h-3 w-3" /> {eUrls.length} {eUrls.length === 1 ? 'Bill' : 'Bills'}
                                </Button>
                              );
                            })()}
                            {isEditable && (
                              <>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => openEditSubEntry(selectedDetailRecord, entry)}
                                  className="h-7 w-7 p-0 text-slate-500 hover:text-orange-600 hover:bg-orange-50"
                                  title="Edit this entry"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => handleDeleteSubEntry(selectedDetailRecord, entry.id)}
                                  className="h-7 w-7 p-0 text-slate-400 hover:text-rose-600"
                                  title="Delete this entry"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </>
                            )}
                          </div>
                        </div>
                        {(entry.travel_from || entry.travel_to) && (
                          <div className="flex items-center gap-1.5 text-slate-700 font-medium">
                            <MapPin className="h-3.5 w-3.5 text-orange-500 shrink-0" />
                            <span>{entry.travel_from || 'Start'} → {entry.travel_to || 'End'}</span>
                          </div>
                        )}
                        {entry.description && (
                          <p className="text-[11px] text-slate-600 bg-slate-50 rounded-md px-2.5 py-1.5 border border-slate-100">
                            {entry.description}
                          </p>
                        )}
                        <InlineReceiptStrip
                          receipts={collectClaimReceipts(selectedDetailRecord, modalEntries).filter((r) => r.tripIndex === idx)}
                          onOpenReceipt={(item) => openClaimReceipts(selectedDetailRecord, item.url, item.fieldKey, item.tripIndex)}
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Itemized Trips List (Outstation Monthly Card) */}
              {selectedDetailRecord.expense_type === 'outstation' && (
                <div className="space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Outstation Trips ({modalEntries.length})
                    </h4>
                    {selectedDetailRecord.status === 'draft' && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openAddEntryToCard(selectedDetailRecord)}
                        className="h-7 text-xs px-2.5 gap-1 border-indigo-300 text-indigo-700 bg-indigo-50 hover:bg-indigo-100 font-semibold"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add Another Outstation Trip
                      </Button>
                    )}
                  </div>

                  {modalEntries.map((trip: any, tripIdx: number) => {
                    const details = trip.outstation_details || {};
                    const items = details.items || {};
                    return (
                      <div key={trip.id || tripIdx} className="p-3 rounded-xl border border-indigo-200 bg-indigo-50/25 space-y-2.5">
                        <div className="flex items-start justify-between gap-2 pb-2 border-b border-indigo-100 flex-wrap">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <Badge className="bg-indigo-600 text-white border-indigo-600 text-[10px] font-bold">
                                Trip #{tripIdx + 1}
                              </Badge>
                              <span className="font-bold text-slate-900">
                                {details.trip_from || trip.travel_from || 'Origin'} → {details.trip_to || trip.travel_to || 'Destination'} ({details.trip_days || 1} Days)
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 mt-1">
                              {trip.trip_start_date
                                ? format(parseISO(trip.trip_start_date), 'dd MMM yyyy')
                                : trip.expense_date
                                ? format(parseISO(trip.expense_date), 'dd MMM yyyy')
                                : ''}
                              {trip.trip_end_date ? ` to ${format(parseISO(trip.trip_end_date), 'dd MMM yyyy')}` : ''}
                              {details.purpose || trip.description ? ` • ${details.purpose || trip.description}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-sm text-indigo-900 mr-1">
                              ₹{Number(trip.amount || 0).toLocaleString('en-IN')}
                            </span>
                            {isEditable && (
                              <>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => openEditSubEntry(selectedDetailRecord, trip)}
                                  className="h-7 w-7 p-0 text-slate-500 hover:text-indigo-700 hover:bg-indigo-100"
                                  title="Edit this trip"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => handleDeleteSubEntry(selectedDetailRecord, trip.id)}
                                  className="h-7 w-7 p-0 text-slate-400 hover:text-rose-600"
                                  title="Delete this trip"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </>
                            )}
                          </div>
                        </div>

                        {(() => {
                          const tripReceipts = collectOutstationTripReceipts(trip, tripIdx);
                          const byField = (fk: ClaimReceiptItem['fieldKey'], exactLabel?: string) =>
                            tripReceipts.filter(
                              (r) => r.fieldKey === fk && (!exactLabel || r.fieldLabel === exactLabel)
                            );
                          const travelRecs = byField('travel');
                          const hotelRecs = byField('hotel');
                          const foodRecs = byField('food');
                          const otherRecs = byField('other');
                          return (
                        <div className="space-y-2">
                          {/* 1. Travel */}
                          <div className="p-2.5 border border-blue-200/80 rounded-lg bg-white space-y-2">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-2">
                                <Plane className="h-4 w-4 text-blue-600 shrink-0" />
                                <div>
                                  <span className="font-bold text-slate-800">1. Travel Fare / Tickets</span>
                                  <p className="text-[11px] text-slate-500">
                                    {items?.travel?.mode || 'Travel'}
                                    {items?.travel?.booking_ref ? ` • Ref: ${items.travel.booking_ref}` : ''}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <Badge className={travelRecs.length > 0 ? 'bg-blue-100 text-blue-800 border-blue-200 text-[10px]' : 'bg-slate-100 text-slate-500 border-slate-200 text-[10px]'}>
                                  {travelRecs.length > 0 ? `${travelRecs.length} ${travelRecs.length === 1 ? 'Bill' : 'Bills'}` : 'No Bill'}
                                </Badge>
                                <span className="font-bold text-slate-900">
                                  ₹{(items?.travel?.amount || 0).toLocaleString('en-IN')}
                                </span>
                              </div>
                            </div>
                            <InlineReceiptStrip
                              receipts={travelRecs}
                              onOpenReceipt={(item) => openClaimReceipts(selectedDetailRecord, item.url, item.fieldKey, item.tripIndex)}
                            />
                          </div>

                          {/* 2. Hotel */}
                          <div className="p-2.5 border border-purple-200/80 rounded-lg bg-white space-y-2">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-2">
                                <Hotel className="h-4 w-4 text-purple-600 shrink-0" />
                                <div>
                                  <span className="font-bold text-slate-800">2. Hotel / Lodging</span>
                                  <p className="text-[11px] text-slate-500">
                                    {items?.hotel?.hotel_name || 'Hotel Stay'}
                                    {items?.hotel?.nights ? ` • ${items.hotel.nights} Nights` : ''}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <Badge className={hotelRecs.length > 0 ? 'bg-purple-100 text-purple-800 border-purple-200 text-[10px]' : 'bg-slate-100 text-slate-500 border-slate-200 text-[10px]'}>
                                  {hotelRecs.length > 0 ? `${hotelRecs.length} ${hotelRecs.length === 1 ? 'Bill' : 'Bills'}` : 'No Bill'}
                                </Badge>
                                <span className="font-bold text-slate-900">
                                  ₹{(items?.hotel?.amount || 0).toLocaleString('en-IN')}
                                </span>
                              </div>
                            </div>
                            <InlineReceiptStrip
                              receipts={hotelRecs}
                              onOpenReceipt={(item) => openClaimReceipts(selectedDetailRecord, item.url, item.fieldKey, item.tripIndex)}
                            />
                          </div>

                          {/* 3. Food */}
                          <div className="p-2.5 border border-emerald-200/80 rounded-lg bg-white space-y-2">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-2">
                                <Utensils className="h-4 w-4 text-emerald-600 shrink-0" />
                                <div>
                                  <span className="font-bold text-slate-800">3. Food / Meals</span>
                                  <p className="text-[11px] text-slate-500">
                                    {items?.food?.description || 'Tour meals'}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <Badge className={foodRecs.length > 0 ? 'bg-emerald-100 text-emerald-800 border-emerald-200 text-[10px]' : 'bg-slate-100 text-slate-500 border-slate-200 text-[10px]'}>
                                  {foodRecs.length > 0 ? `${foodRecs.length} ${foodRecs.length === 1 ? 'Bill' : 'Bills'}` : 'No Bill'}
                                </Badge>
                                <span className="font-bold text-slate-900">
                                  ₹{(items?.food?.amount || 0).toLocaleString('en-IN')}
                                </span>
                              </div>
                            </div>
                            <InlineReceiptStrip
                              receipts={foodRecs}
                              onOpenReceipt={(item) => openClaimReceipts(selectedDetailRecord, item.url, item.fieldKey, item.tripIndex)}
                            />
                          </div>

                          {/* 4. Other */}
                          <div className="p-2.5 border border-cyan-200/80 rounded-lg bg-white space-y-2">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-2">
                                <Shirt className="h-4 w-4 text-cyan-600 shrink-0" />
                                <div>
                                  <span className="font-bold text-slate-800">4. Other (Laundry & Miscellaneous)</span>
                                  <p className="text-[11px] text-slate-500">
                                    {items?.other?.description || 'Incidentals, laundry, local transit'}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <Badge className={otherRecs.length > 0 ? 'bg-cyan-100 text-cyan-800 border-cyan-200 text-[10px]' : 'bg-slate-100 text-slate-500 border-slate-200 text-[10px]'}>
                                  {otherRecs.length > 0 ? `${otherRecs.length} ${otherRecs.length === 1 ? 'Bill' : 'Bills'}` : 'No Bill'}
                                </Badge>
                                <span className="font-bold text-slate-900">
                                  ₹{(items?.other?.amount || 0).toLocaleString('en-IN')}
                                </span>
                              </div>
                            </div>
                            <InlineReceiptStrip
                              receipts={otherRecs}
                              onOpenReceipt={(item) => openClaimReceipts(selectedDetailRecord, item.url, item.fieldKey, item.tripIndex)}
                            />
                          </div>

                          {/* Custom Created Items */}
                          {Array.isArray(items?.custom_items) &&
                            items.custom_items.map((cItem: any, idx: number) => {
                              const cLabel = `Custom: ${(cItem.name || `Custom Option #${idx + 1}`).trim()}`;
                              const cRecs = byField('custom', cLabel);
                              return (
                              <div
                                key={cItem.id || idx}
                                className="p-2.5 border border-orange-200 rounded-lg bg-orange-50/40 space-y-2"
                              >
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <div className="flex items-center gap-2">
                                    <Tag className="h-4 w-4 text-orange-600 shrink-0" />
                                    <div>
                                      <span className="font-bold text-slate-800">{cItem.name}</span>
                                      {cItem.description && (
                                        <p className="text-[11px] text-slate-500">{cItem.description}</p>
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <Badge className={cRecs.length > 0 ? 'bg-orange-100 text-orange-800 border-orange-200 text-[10px]' : 'bg-slate-100 text-slate-500 border-slate-200 text-[10px]'}>
                                      {cRecs.length > 0 ? `${cRecs.length} ${cRecs.length === 1 ? 'Bill' : 'Bills'}` : 'No Bill'}
                                    </Badge>
                                    <span className="font-bold text-slate-900">
                                      ₹{Number(cItem.amount || 0).toLocaleString('en-IN')}
                                    </span>
                                  </div>
                                </div>
                                <InlineReceiptStrip
                                  receipts={cRecs}
                                  onOpenReceipt={(item) => openClaimReceipts(selectedDetailRecord, item.url, item.fieldKey, item.tripIndex)}
                                />
                              </div>
                              );
                            })}

                          {/* 5. DA (only shown for legacy records with DA > 0) */}
                          {(items?.da?.amount || 0) > 0 && (
                            <div className="p-2.5 border rounded-lg bg-white flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <Coins className="h-4 w-4 text-amber-600 shrink-0" />
                                <div>
                                  <span className="font-bold text-slate-800">DA (Daily Allowance)</span>
                                  <p className="text-[11px] text-slate-500">
                                    {items?.da?.days || details?.trip_days || 1} Days
                                    {items?.da?.daily_rate ? ` @ ₹${items.da.daily_rate}/day` : ''}
                                  </p>
                                </div>
                              </div>
                              <span className="font-bold text-slate-900">
                                ₹{(items?.da?.amount || 0).toLocaleString('en-IN')}
                              </span>
                            </div>
                          )}
                        </div>
                          );
                        })()}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Total Card */}
              <div className="p-3 bg-slate-900 text-white rounded-xl flex items-center justify-between">
                <div>
                  <span className="text-xs text-slate-400 block">
                    Total Monthly Card Amount ({modalEntries.length} {modalEntries.length === 1 ? 'Entry' : 'Entries'})
                  </span>
                  {selectedDetailRecord.status === 'approved' || selectedDetailRecord.status === 'paid' ? (
                    <span className="text-sm font-bold text-emerald-400">
                      Approved: ₹
                      {(selectedDetailRecord.approved_amount !== undefined
                        ? selectedDetailRecord.approved_amount
                        : selectedDetailRecord.amount
                      ).toLocaleString('en-IN')}
                    </span>
                  ) : selectedDetailRecord.status === 'draft' ? (
                    <span className="text-xs text-slate-300 font-medium">Saved in Draft Card — Add more daily entries or submit month</span>
                  ) : (
                    <span className="text-xs text-amber-300 font-medium">Awaiting HR Review</span>
                  )}
                </div>
                <div className="text-right">
                  <span className="text-xl font-bold">₹{Number(selectedDetailRecord.amount).toLocaleString('en-IN')}</span>
                </div>
              </div>

              {/* Activity History Timeline */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 uppercase tracking-wider">
                  <History className="h-3.5 w-3.5 text-orange-600" />
                  <span>Claim History & Activity</span>
                </div>
                <div className="space-y-2.5 pl-2 border-l-2 border-orange-200">
                  {getExpenseTimeline(selectedDetailRecord).map((item, idx) => (
                    <div key={idx} className="relative pl-3 text-xs">
                      <span className="w-2 h-2 rounded-full bg-orange-500 absolute -left-[5px] top-1.5 ring-2 ring-white" />
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="font-bold text-slate-900">{item.action}</span>
                        <span className="text-[10px] text-slate-400">
                          {item.at ? format(new Date(item.at), 'dd MMM yyyy, hh:mm a') : ''}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        <span className="font-medium text-slate-700">{item.actor}</span>
                        {item.details ? ` — ${item.details}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Edit / Lock Footer */}
              <DialogFooter className="pt-1 flex items-center justify-between sm:justify-between gap-2 flex-wrap">
                {selectedDetailRecord.status === 'draft' && selectedDetailRecord.expense_type !== 'outstation' ? (
                  <Button
                    type="button"
                    onClick={() => openAddEntryToCard(selectedDetailRecord)}
                    className="bg-orange-600 hover:bg-orange-700 text-white font-semibold gap-1.5 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Entry to Card
                  </Button>
                ) : isEditable ? (
                  <Button
                    type="button"
                    onClick={() => openEditSubEntry(selectedDetailRecord, modalEntries[0])}
                    className="bg-orange-600 hover:bg-orange-700 text-white font-semibold gap-1.5 text-xs"
                  >
                    <Pencil className="h-3.5 w-3.5" /> Edit {modalEntries.length > 1 ? 'First Entry' : 'Claim'}
                  </Button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                    <Lock className="h-3.5 w-3.5 text-slate-400" />
                    {selectedDetailRecord.status === 'approved' || selectedDetailRecord.status === 'paid'
                      ? 'Approved card cannot be edited'
                      : 'Claim closed'}
                  </span>
                )}
                <Button type="button" variant="outline" onClick={() => setSelectedDetailRecord(null)} className="text-xs">
                  Close
                </Button>
              </DialogFooter>
            </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* ================= MONTHLY BULK SUBMIT CONFIRMATION DIALOG ================= */}
      <Dialog open={submitMonthDialogOpen} onOpenChange={setSubmitMonthDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2 text-slate-900">
              <Send className="h-4 w-4 text-orange-600" />
              Submit Expenses for Approval
            </DialogTitle>
            <DialogDescription>
              All saved draft expenses for {selectedMonth ? format(parseISO(`${selectedMonth}-01`), 'MMMM yyyy') : 'the selected month'} will be submitted together for HR approval.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-1 text-xs">
            <div className="p-3 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-between">
              <div>
                <span className="text-slate-600 block">Monthly Cards to Submit</span>
                <span className="text-base font-bold text-slate-900">
                  {draftExpensesInMonth.length} Card{draftExpensesInMonth.length > 1 ? 's' : ''} (
                  {draftExpensesInMonth.reduce((sum, e) => sum + getNormalizedEntries(e).length, 0)} Entries)
                </span>
              </div>
              <div className="text-right">
                <span className="text-slate-600 block">Total Amount</span>
                <span className="text-base font-bold text-orange-700">₹{draftTotalAmount.toLocaleString('en-IN')}</span>
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setSubmitMonthDialogOpen(false)} disabled={submittingMonth}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleSubmitMonthToHR}
              disabled={submittingMonth}
              className="bg-orange-600 hover:bg-orange-700 text-white font-semibold gap-1.5"
            >
              {submittingMonth ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Sending to HR...
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" /> Confirm & Send ({draftExpensesInMonth.length})
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ================= FULL-BILL RECEIPT VIEWER DIALOG ================= */}
      <ReceiptViewerDialog
        open={viewerState.open}
        onClose={() => setViewerState((prev) => ({ ...prev, open: false }))}
        receipts={viewerState.receipts}
        activeIndex={viewerState.index}
        onChangeIndex={(idx) => setViewerState((prev) => ({ ...prev, index: idx }))}
        claimNumber={viewerState.claimNumber}
        employeeName={viewerState.employeeName}
      />

      {/* Mobile Floating Action Button (Always visible on mobile) */}
      <button
        type="button"
        onClick={() => {
          resetForm();
          setModalOpen(true);
        }}
        className="sm:hidden fixed right-4 bottom-20 z-40 flex items-center gap-2 px-4 py-3 bg-orange-600 hover:bg-orange-700 text-white rounded-full shadow-2xl font-bold text-xs active:scale-95 transition-all border-2 border-white shadow-orange-500/30"
        title="Submit New Expense Claim"
      >
        <Plus className="w-4 h-4 stroke-[3]" />
        <span>New Claim</span>
      </button>
    </div>
  );
}
