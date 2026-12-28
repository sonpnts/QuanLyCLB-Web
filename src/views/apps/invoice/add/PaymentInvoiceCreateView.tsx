'use client'

import { useEffect, useMemo, useRef, useState } from 'react'

import { useRouter, useSearchParams } from 'next/navigation'

import { toLocalISOString } from '@/utils/dateTime'

import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import CardHeader from '@mui/material/CardHeader'
import Checkbox from '@mui/material/Checkbox'
import CircularProgress from '@mui/material/CircularProgress'
import Divider from '@mui/material/Divider'
import FormControl from '@mui/material/FormControl'
import FormControlLabel from '@mui/material/FormControlLabel'
import Grid from '@mui/material/Grid2'
import IconButton from '@mui/material/IconButton'
import FormHelperText from '@mui/material/FormHelperText'
import InputLabel from '@mui/material/InputLabel'
import MenuItem from '@mui/material/MenuItem'
import Paper from '@mui/material/Paper'
import Select from '@mui/material/Select'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'

import { useAuth } from '@/contexts/authContext'
import { useNotification } from '@/contexts/notificationContext'
import classService from '@/services/classService'
import oneTimeFeeService from '@/services/oneTimeFeeService'
import paymentService, { type ExamFeeOptionType, type TuitionDebtMonthType, type TuitionQuoteType } from '@/services/paymentService'
import productService from '@/services/productService'
import studentService from '@/services/studentService'
import StudentZaloLinkPromptDialog from '@/components/student/StudentZaloLinkPromptDialog'
import ReceiptPreviewDialog from '@/views/apps/invoice/preview/ReceiptPreviewDialog'
import type { ClassType , ClassUserAssignment } from '@/types/apps/classTypes'
import type { OneTimeFeeOptionType } from '@/types/apps/oneTimeFeeTypes'
import type { ProductBundleType, ProductType, ProductVariantType } from '@/types/apps/productTypes'
import type { StudentType } from '@/types/apps/studentTypes'
import { clearPaymentInvoiceDraft, readPaymentInvoiceDraft } from '@/utils/paymentDraft'
import { hasPermission } from '@/utils/permissionUtils'
import { hasAdminRole } from '@/utils/roleUtils'

const PAYMENT_TYPE_TUITION = 0
const PAYMENT_TYPE_EXAM_FEE = 1
const PAYMENT_TYPE_BUY_PRODUCT = 3
const PAYMENT_TYPE_FACILITY_FEE = 4
const PAYMENT_TYPE_CODE_CHANGE_FEE = 5
const PAYMENT_TYPE_OTHER = 6
const SUPPORTED_ONE_TIME_FEE_CODES = new Set(['CSVC', 'CODE_CHANGE'])

const PAYMENT_METHOD_CASH = 0
const PAYMENT_METHOD_BANK_TRANSFER = 1

const YEARS = Array.from({ length: 4 }, (_, index) => new Date().getFullYear() - 1 + index)

type ProductRow =
  | {
      id: string
      type: 'product'
      productId: string
      productVariantId: string
      quantity: number
    }
  | {
      id: string
      type: 'combo'
      bundleId: string
      items: Array<{
        productId: string
        productVariantId: string
        quantity: number
        bundleDiscountAmount: number
      }>
    }

type OtherFeeRow = {
  id: string
  description: string
  amount: number
}

type TuitionMonthRow = {
  id: string
  month: number
  year: number
}

const createRowId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`

const createTuitionMonthRow = (month = new Date().getMonth() + 1, year = new Date().getFullYear()): TuitionMonthRow => ({
  id: createRowId(),
  month,
  year
})

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount)

const getActiveProductVariants = (product?: ProductType | null) =>
  (product?.variants || []).filter(variant => variant.isActive !== false)

const getProductVariant = (product?: ProductType | null, variantId?: string): ProductVariantType | null =>
  getActiveProductVariants(product).find(variant => variant.id === variantId) || null

const getAvailableProductStock = (product?: ProductType | null, variantId?: string) => {
  if (!product) return 0

  if (product.hasVariants) {
    if (!variantId) {
      return Number(product.totalStockQuantity || 0)
    }

    return Number(getProductVariant(product, variantId)?.stockQuantity || 0)
  }

  return Number(product.totalStockQuantity || 0)
}

const getProductUnitPrice = (product?: ProductType | null, variantId?: string) => {
  if (!product) return 0

  return Number(product.unitPrice || 0) + Number(getProductVariant(product, variantId)?.additionalPrice || 0)
}

const getProductDisplayName = (product?: ProductType | null, variantId?: string) => {
  if (!product) return ''

  const variant = getProductVariant(product, variantId)

  return variant ? `${product.name} - ${variant.label}` : product.name
}

const getProductRowUnitPrice = (product: ProductType | null | undefined, row: Extract<ProductRow, { type: 'product' }>) =>
  Math.max(0, getProductUnitPrice(product, row.productVariantId))

const PaymentInvoiceCreateView = () => {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { auth } = useAuth()
  const { showNotification } = useNotification()

  const draftKey = searchParams.get('draft') || ''

  const isAdmin = useMemo(
    () => hasPermission(auth?.permissions, 'Payment.Collect.ManageAll') || hasAdminRole(auth?.roles),
    [auth?.permissions, auth?.roles]
  )

  const [loadingInit, setLoadingInit] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [classes, setClasses] = useState<ClassType[]>([])
  const [students, setStudents] = useState<StudentType[]>([])
  const [products, setProducts] = useState<ProductType[]>([])
  const [bundles, setBundles] = useState<ProductBundleType[]>([])
  const [selectedStudent, setSelectedStudent] = useState<StudentType | null>(null)
  const [tuitionMonths, setTuitionMonths] = useState<TuitionMonthRow[]>([createTuitionMonthRow()])
  const [tuitionQuotes, setTuitionQuotes] = useState<Record<string, TuitionQuoteType | null>>({})
  const [loadingQuote, setLoadingQuote] = useState(false)
  const [examFeeOptions, setExamFeeOptions] = useState<ExamFeeOptionType[]>([])
  const [loadingExamOptions, setLoadingExamOptions] = useState(false)
  const [oneTimeFeeOptions, setOneTimeFeeOptions] = useState<OneTimeFeeOptionType[]>([])
  const [loadingOneTimeFees, setLoadingOneTimeFees] = useState(false)
  const [selectedOneTimeFees, setSelectedOneTimeFees] = useState<Record<string, boolean>>({})
  const [productRows, setProductRows] = useState<ProductRow[]>([])
  const [otherFeeRows, setOtherFeeRows] = useState<OtherFeeRow[]>([])
  const [isGuest, setIsGuest] = useState(false)
  const [proofFile, setProofFile] = useState<File | null>(null)
  const [proofPreview, setProofPreview] = useState<string | null>(null)
  const [draftInfo, setDraftInfo] = useState<ReturnType<typeof readPaymentInvoiceDraft>>(null)
  const [zaloPromptOpen, setZaloPromptOpen] = useState(false)
  const [receiptPreviewOpen, setReceiptPreviewOpen] = useState(false)
  const [previewReceiptNumber, setPreviewReceiptNumber] = useState<string | null>(null)
  const [tuitionDebtMonths, setTuitionDebtMonths] = useState<TuitionDebtMonthType[]>([])
  const [debtResolvedStudentId, setDebtResolvedStudentId] = useState('')
  const initializedDraftRef = useRef(false)
  const tuitionTouchedRef = useRef(false)
  const examTouchedRef = useRef(false)
  const debtFetchedStudentRef = useRef('')

  const [form, setForm] = useState({
    classId: '',
    studentId: '',
    collectedByUserId: '',
    method: PAYMENT_METHOD_CASH,
    note: '',
    tuitionEnabled: false,
    discountAmount: '',
    discountReason: '',
    examEnabled: false,
    selectedExamRegistrationId: '',
    buyerName: ''
  })

  const resetForm = () => {
    setForm({
      classId: '',
      studentId: '',
      collectedByUserId: auth?.user?.id || '',
      method: PAYMENT_METHOD_CASH,
      note: '',
      tuitionEnabled: false,
      discountAmount: '',
      discountReason: '',
      examEnabled: false,
      selectedExamRegistrationId: '',
      buyerName: ''
    })
    setTuitionMonths([createTuitionMonthRow()])
    setTuitionQuotes({})
    setExamFeeOptions([])
    setOneTimeFeeOptions([])
    setSelectedOneTimeFees({})
    setProductRows([])
    setOtherFeeRows([])
    setIsGuest(false)
    if (proofPreview) {
      URL.revokeObjectURL(proofPreview)
    }
    setProofFile(null)
    setProofPreview(null)
  }

  useEffect(() => {
    setDraftInfo(readPaymentInvoiceDraft(draftKey))
    initializedDraftRef.current = false
  }, [draftKey])

  useEffect(() => {
    const loadInit = async () => {
      try {
        setLoadingInit(true)

        const [classRes, productRes, bundleRes] = await Promise.all([
          isAdmin ? classService.getClasses({ isActive: true, pageSize: 1000 }) : classService.getClassesByUserId(auth?.user?.id || ''),
          productService.getProducts({ pageSize: 300, isActive: true }),
          productService.getBundleSaleOptions()
        ])

        setClasses((classRes.data || []).filter(item => item.isActive !== false))
        setProducts((productRes.data || []).filter(item => item.isActive))
        setBundles((bundleRes.data || []).filter(item => item.isActive !== false))
      } finally {
        setLoadingInit(false)
      }
    }

    if (auth?.user?.id) {
      loadInit()
    }
  }, [auth?.user?.id, isAdmin])

  useEffect(() => {
    if (!draftInfo || initializedDraftRef.current || loadingInit) return

    initializedDraftRef.current = true
    debtFetchedStudentRef.current = '' // buộc tải lại các tháng nợ khi mở draft mới
    setDebtResolvedStudentId('')
    setForm(prev => ({
      ...prev,
      classId: draftInfo.classId || prev.classId,
      studentId: draftInfo.studentId || prev.studentId,
      collectedByUserId: auth?.user?.id || prev.collectedByUserId,
      tuitionEnabled: draftInfo.initialMode === 'tuition',
      examEnabled: draftInfo.initialMode === 'exam'
    }))

    if (draftInfo.forMonth && draftInfo.forYear) {
      setTuitionMonths([createTuitionMonthRow(draftInfo.forMonth, draftInfo.forYear)])
    }
  }, [auth?.user?.id, draftInfo, loadingInit])

  useEffect(() => {
    if (!auth?.user?.id) return
    if (form.collectedByUserId) return

    setForm(prev => ({ ...prev, collectedByUserId: auth.user.id }))
  }, [auth?.user?.id, form.collectedByUserId])

  useEffect(() => {
    const loadStudents = async () => {
      if (!form.classId) {
        setStudents([])
        setSelectedStudent(null)

        return
      }

      const response = await studentService.getStudents({ classId: form.classId, isSuspended: false, pageSize: 1000 })
      const rows = response.data || []

      setStudents(rows)

      if (form.studentId) {
        setSelectedStudent(rows.find(item => item.id === form.studentId) || null)
      } else {
        setSelectedStudent(null)
      }
    }

    loadStudents()
  }, [form.classId, form.studentId])

  // Tải các tháng nợ phí sinh hoạt của học viên (logic giống báo cáo nợ phí sinh hoạt)
  // và tự động chọn sẵn vào danh sách học phí tháng cần thu
  useEffect(() => {
    let isMounted = true

    const loadTuitionDebtMonths = async () => {
      if (!form.studentId) {
        debtFetchedStudentRef.current = ''

        if (isMounted) {
          setTuitionDebtMonths([])
          setDebtResolvedStudentId('')
        }

        return
      }

      if (debtFetchedStudentRef.current === form.studentId) return
      debtFetchedStudentRef.current = form.studentId

      const response = await paymentService.getTuitionDebtMonths(form.studentId)

      if (!isMounted || debtFetchedStudentRef.current !== form.studentId) return

      const months = response.success && response.data ? response.data : []

      setTuitionDebtMonths(months)

      if (months.length > 0) {
        setTuitionMonths(prev => {
          const existingKeys = new Set(prev.map(row => `${row.month}/${row.year}`))
          const missingMonths = months.filter(item => !existingKeys.has(`${item.month}/${item.year}`))

          if (missingMonths.length === 0) return prev

          return [...prev, ...missingMonths.map(item => createTuitionMonthRow(item.month, item.year))].sort(
            (a, b) => a.year - b.year || a.month - b.month
          )
        })
      }

      // Đánh dấu tháng nợ đã tải xong -> lúc này mới tải học phí quote (tránh gọi API 2 đợt)
      setDebtResolvedStudentId(form.studentId)
    }

    loadTuitionDebtMonths()

    return () => {
      isMounted = false
    }
  }, [form.studentId, draftInfo])

  useEffect(() => {
    let isMounted = true

    const loadTuitionQuote = async () => {
      if (!form.classId || !form.studentId) {
        if (isMounted) setTuitionQuotes({})

        return
      }

      // Chờ các tháng nợ được tải và chọn sẵn xong mới tính học phí (tránh gọi API 2 đợt)
      if (debtResolvedStudentId !== form.studentId) return

      try {
        if (isMounted) setLoadingQuote(true)
        const quoteEntries = await Promise.all(
          tuitionMonths.map(async item => {
            const response = await paymentService.getTuitionQuote(form.classId, form.studentId, item.month, item.year, undefined)

            return [item.id, response.success ? response.data || null : null] as const
          })
        )

        if (!isMounted) return

        const nextQuotes: Record<string, TuitionQuoteType | null> = {}

        for (const [itemId, quote] of quoteEntries) {
          nextQuotes[itemId] = quote
        }

        setTuitionQuotes(nextQuotes)

        if (!tuitionTouchedRef.current) {
          const hasPayableMonth = Object.values(nextQuotes).some(item => item && !item.alreadyPaid)

          setForm(prev => ({ ...prev, tuitionEnabled: hasPayableMonth }))
        }
      } catch {
        if (!isMounted) return
        setTuitionQuotes({})

        if (!tuitionTouchedRef.current) {
          setForm(prev => ({ ...prev, tuitionEnabled: false }))
        }
      } finally {
        if (isMounted) setLoadingQuote(false)
      }
    }

    loadTuitionQuote()

    return () => {
      isMounted = false
    }
  }, [form.classId, form.studentId, tuitionMonths, debtResolvedStudentId])

  useEffect(() => {
    let isMounted = true

    const loadExamOptions = async () => {
      if (!form.classId || !form.studentId) {
        if (isMounted) {
          setExamFeeOptions([])
          setForm(prev => ({
            ...prev,
            examEnabled: false,
            selectedExamRegistrationId: ''
          }))
        }

        return
      }

      try {
        if (isMounted) setLoadingExamOptions(true)
        const response = await paymentService.getExamFeeOptions(form.classId, form.studentId)
        const options = response.data || []

        if (!isMounted) return

        setExamFeeOptions(options)

        const defaultRegistrationId = options.find(item => item.isSuggested)?.registrationId || options[0]?.registrationId || ''

        setForm(prev => {
          const hasCurrentSelection = options.some(item => item.registrationId === prev.selectedExamRegistrationId)
          const nextSelectedExamRegistrationId = hasCurrentSelection ? prev.selectedExamRegistrationId : defaultRegistrationId

          return {
            ...prev,
            selectedExamRegistrationId: nextSelectedExamRegistrationId,
            examEnabled: options.length > 0 ? true : false
          }
        })
      } finally {
        if (isMounted) setLoadingExamOptions(false)
      }
    }

    loadExamOptions()

    return () => {
      isMounted = false
    }
    // Chỉ tải lại khi đổi lớp/học viên — KHÔNG phụ thuộc selectedExamRegistrationId
    // vì chính effect này set giá trị mặc định (tránh gọi API exam-fee-options 2 lần)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.classId, form.studentId])

  useEffect(() => {
    let isMounted = true

    const loadOneTimeFees = async () => {
      if (!form.classId || !form.studentId) {
        if (isMounted) {
          setOneTimeFeeOptions([])
          setSelectedOneTimeFees({})
        }

        return
      }

      try {
        if (isMounted) setLoadingOneTimeFees(true)
        const response = await oneTimeFeeService.getOptions(form.studentId, form.classId)
        const options = (response.data || []).filter(item => SUPPORTED_ONE_TIME_FEE_CODES.has(String(item.feeCode || '').toUpperCase()))

        if (!isMounted) return

        setOneTimeFeeOptions(options)
        setSelectedOneTimeFees(prev => {
          const next: Record<string, boolean> = {}

          for (const option of options) {
            next[option.feeCode] = prev[option.feeCode] ?? true
          }

          return next
        })
      } finally {
        if (isMounted) setLoadingOneTimeFees(false)
      }
    }

    loadOneTimeFees()

    return () => {
      isMounted = false
    }
  }, [form.classId, form.studentId, draftInfo?.initialMode])

  useEffect(() => {
    return () => {
      if (proofPreview) {
        URL.revokeObjectURL(proofPreview)
      }
    }
  }, [proofPreview])

  const selectedExamOption = useMemo(
    () => examFeeOptions.find(item => item.registrationId === form.selectedExamRegistrationId) || null,
    [examFeeOptions, form.selectedExamRegistrationId]
  )

  const tuitionMonthSummaries = useMemo(
    () =>
      tuitionMonths.map(item => ({
        row: item,
        quote: tuitionQuotes[item.id] || null
      })),
    [tuitionMonths, tuitionQuotes]
  )

  // Danh sách năm cho dropdown — bổ sung cả các năm nợ cũ nằm ngoài khoảng mặc định
  const tuitionYearOptions = useMemo(() => {
    const years = new Set<number>(YEARS)

    tuitionMonths.forEach(row => years.add(row.year))

    return Array.from(years).sort((a, b) => a - b)
  }, [tuitionMonths])

  useEffect(() => {
    if (!form.examEnabled || oneTimeFeeOptions.length === 0) return

    setSelectedOneTimeFees(prev => {
      let hasChanges = false
      const next = { ...prev }

      for (const option of oneTimeFeeOptions) {
        if (option.isRequiredForExam && !next[option.feeCode]) {
          next[option.feeCode] = true
          hasChanges = true
        }
      }

      return hasChanges ? next : prev
    })
  }, [form.examEnabled, oneTimeFeeOptions])

  const selectedClass = useMemo(
    () => classes.find(item => item.id === form.classId) || null,
    [classes, form.classId]
  )

  const collectorOptions = useMemo(() => {
    const currentUserId = auth?.user?.id
    const currentUserName = auth?.user?.fullName || auth?.user?.email || 'Người dùng hiện tại'
    const map = new Map<string, string>()

    if (currentUserId) {
      map.set(currentUserId, currentUserName)
    }

    const addAssignment = (assignment?: ClassUserAssignment[]) => {
      ;(assignment || []).forEach(item => {
        if (!map.has(item.userId)) {
          map.set(item.userId, item.fullName)
        }
      })
    }

    addAssignment(selectedClass?.coaches)
    addAssignment(selectedClass?.assistants)

    return Array.from(map.entries()).map(([id, fullName]) => ({ id, fullName }))
  }, [auth?.user?.email, auth?.user?.fullName, auth?.user?.id, selectedClass])

  const selectedOneTimeItems = useMemo(
    () => oneTimeFeeOptions.filter(item => selectedOneTimeFees[item.feeCode]),
    [oneTimeFeeOptions, selectedOneTimeFees]
  )

  const productTotal = useMemo(
    () =>
      productRows.reduce((sum, row) => {
        if (row.type === 'product') {
          const product = products.find(item => item.id === row.productId)
          if (!product) return sum
          return sum + getProductRowUnitPrice(product, row) * Number(row.quantity || 0)
        } else {
          const bundle = bundles.find(b => b.id === row.bundleId)
          if (!bundle) return sum
          const comboItemsTotal = row.items.reduce((itemSum, item) => {
            const product = products.find(p => p.id === item.productId)
            if (!product) return itemSum
            const unitPrice = Math.max(0, getProductUnitPrice(product, item.productVariantId) - Number(item.bundleDiscountAmount || 0))
            return itemSum + unitPrice * Number(item.quantity || 0)
          }, 0)
          return sum + comboItemsTotal
        }
      }, 0),
    [productRows, products, bundles]
  )

  const otherFeeTotal = useMemo(
    () => otherFeeRows.reduce((sum, row) => sum + Number(row.amount || 0), 0),
    [otherFeeRows]
  )

  const oneTimeFeeTotal = useMemo(
    () => selectedOneTimeItems.reduce((sum, row) => sum + Number(row.amount || 0), 0),
    [selectedOneTimeItems]
  )

  const tuitionPayableAmount = tuitionMonthSummaries.reduce((sum, item) => sum + Number(item.quote?.finalAmount || 0), 0)
  const examFeeAmount = Number(selectedExamOption?.feeAmount || 0)
  const invoiceTotalGrossAmount =
    (form.tuitionEnabled ? tuitionPayableAmount : 0) +
    (form.examEnabled ? examFeeAmount : 0) +
    oneTimeFeeTotal +
    productTotal +
    otherFeeTotal

  const discountAmount = Number(form.discountAmount || 0)
  const grandTotal = Math.max(0, invoiceTotalGrossAmount - discountAmount)
  const studentHasZalo = Boolean(selectedStudent?.userIdZalo?.trim())
  const shouldSendZaloConfirmation = form.tuitionEnabled && tuitionPayableAmount > 0

  const addTuitionMonth = () => {
    setTuitionMonths(prev => {
      const lastRow = prev[prev.length - 1]

      if (!lastRow) return [createTuitionMonthRow()]

      const nextMonth = lastRow.month === 12 ? 1 : lastRow.month + 1
      const nextYear = lastRow.month === 12 ? lastRow.year + 1 : lastRow.year

      return [...prev, createTuitionMonthRow(nextMonth, nextYear)]
    })
  }

  const updateTuitionMonth = (id: string, payload: Partial<Omit<TuitionMonthRow, 'id'>>) => {
    setTuitionMonths(prev => prev.map(item => (item.id === id ? { ...item, ...payload } : item)))
  }

  const removeTuitionMonth = (id: string) => {
    setTuitionMonths(prev => (prev.length === 1 ? prev : prev.filter(item => item.id !== id)))
    setTuitionQuotes(prev => {
      const next = { ...prev }

      delete next[id]

      return next
    })
  }

  const addProductRow = () => {
    setProductRows(prev => [...prev, { id: createRowId(), type: 'product', productId: '', productVariantId: '', quantity: 1 }])
  }

  const addComboRow = () => {
    setProductRows(prev => [...prev, { id: createRowId(), type: 'combo', bundleId: '', items: [] }])
  }

  const handleComboChange = (rowId: string, bundleId: string) => {
    const selectedBundle = bundles.find(item => item.id === bundleId)
    if (!selectedBundle) {
      setProductRows(prev =>
        prev.map(row => (row.id === rowId && row.type === 'combo' ? { ...row, bundleId: '', items: [] } : row))
      )
      return
    }

    const items = selectedBundle.items.map(item => {
      const product = products.find(p => p.id === item.productId)
      const variants = getActiveProductVariants(product)
      let defaultVariantId = ''

      if (product?.hasVariants && variants.length === 1 && Number(variants[0].stockQuantity || 0) > 0) {
        defaultVariantId = variants[0].id
      }

      return {
        productId: item.productId,
        productVariantId: defaultVariantId,
        quantity: Number(item.quantity || 1),
        bundleDiscountAmount: Number(item.discountAmount || 0)
      }
    })

    setProductRows(prev =>
      prev.map(row => (row.id === rowId && row.type === 'combo' ? { ...row, bundleId, items } : row))
    )
  }

  const handleComboVariantChange = (rowId: string, productId: string, productVariantId: string) => {
    setProductRows(prev =>
      prev.map(row => {
        if (row.id === rowId && row.type === 'combo') {
          const nextItems = row.items.map(item =>
            item.productId === productId ? { ...item, productVariantId } : item
          )
          return { ...row, items: nextItems }
        }
        return row
      })
    )
  }

  const updateProductRow = (id: string, payload: Partial<Extract<ProductRow, { type: 'product' }>>) => {
    setProductRows(prev => prev.map(row => (row.id === id && row.type === 'product' ? { ...row, ...payload } : row)))
  }

  const handleProductChange = (id: string, productId: string) => {
    const selectedProduct = products.find(item => item.id === productId)
    const variants = getActiveProductVariants(selectedProduct)

    updateProductRow(id, {
      productId,
      productVariantId: '',
      quantity: 1
    })

    if (selectedProduct && selectedProduct.hasVariants && variants.length === 1 && Number(variants[0].stockQuantity || 0) > 0) {
      updateProductRow(id, { productId, productVariantId: variants[0].id, quantity: 1 })
    }
  }

  const removeProductRow = (id: string) => {
    setProductRows(prev => prev.filter(row => row.id !== id))
  }

  const addOtherFeeRow = () => {
    setOtherFeeRows(prev => [...prev, { id: createRowId(), description: '', amount: 0 }])
  }

  const updateOtherFeeRow = (id: string, payload: Partial<OtherFeeRow>) => {
    setOtherFeeRows(prev => otherFeeRows.map(row => (row.id === id ? { ...row, ...payload } : row)))
  }

  const removeOtherFeeRow = (id: string) => {
    setOtherFeeRows(prev => prev.filter(row => row.id !== id))
  }

  const handleToggleOneTimeFee = (option: OneTimeFeeOptionType, checked: boolean) => {
    if (!checked && form.examEnabled && option.isRequiredForExam) {
      const examName = selectedExamOption?.examSessionName || 'kỳ thi đã đăng ký'

      showNotification(`Do tồn tại đăng ký "${examName}" nên không thể loại bỏ các khoản phí bắt buộc.`, 'error')

return
    }

    setSelectedOneTimeFees(prev => ({
      ...prev,
      [option.feeCode]: checked
    }))
  }

  const handleProofFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] || null

    if (!file) return

    if (!file.type.startsWith('image/')) {
      showNotification('Vui lòng chọn file ảnh cho minh chứng chuyển khoản.', 'error')

return
    }

    if (proofPreview) {
      URL.revokeObjectURL(proofPreview)
    }

    setProofFile(file)
    setProofPreview(URL.createObjectURL(file))
  }

  const buildItems = () => {
    const items: Array<{
      type: number
      classId?: string
      amount?: number
      description?: string
      forMonth?: number
      forYear?: number
      examRegistrationId?: string
      productId?: string
      productVariantId?: string
      discountAmount?: number
      discountReason?: string
    }> = []

    const effectiveClassId = isGuest ? undefined : (form.classId || undefined)

    if (form.tuitionEnabled) {
      // Sắp xếp theo thứ tự tháng tăng dần (tháng nhỏ trước) trước khi tạo biên lai
      const sortedTuitionMonths = [...tuitionMonths].sort((a, b) => a.year - b.year || a.month - b.month)

      sortedTuitionMonths.forEach((row) => {
        items.push({
          type: PAYMENT_TYPE_TUITION,
          classId: effectiveClassId,
          forMonth: row.month,
          forYear: row.year,
          description: `Học phí tháng ${row.month}/${row.year}`
        })
      })
    }

    if (form.examEnabled && form.selectedExamRegistrationId) {
      items.push({
        type: PAYMENT_TYPE_EXAM_FEE,
        classId: effectiveClassId,
        examRegistrationId: form.selectedExamRegistrationId,
        description: 'Lệ phí thi cấp'
      })
    }

    for (const item of selectedOneTimeItems) {
      const normalizedFeeCode = String(item.feeCode || '').toUpperCase()

      items.push({
        type: normalizedFeeCode === 'CSVC' ? PAYMENT_TYPE_FACILITY_FEE : PAYMENT_TYPE_CODE_CHANGE_FEE,
        classId: effectiveClassId,
        amount: Number(item.amount || 0),
        description: item.feeName
      })
    }

    for (const row of productRows) {
      if (row.type === 'product') {
        const quantity = Math.max(1, Number(row.quantity || 1))
        const product = products.find(item => item.id === row.productId)
        const variant = getProductVariant(product, row.productVariantId)

        if (!product) continue
        if (product.hasVariants && !variant) continue

        const retailUnitPrice = getProductUnitPrice(product, variant?.id)
        const effectiveUnitPrice = getProductRowUnitPrice(product, row)
        const lineDiscountAmount = Math.max(0, retailUnitPrice - effectiveUnitPrice)

        for (let index = 0; index < quantity; index += 1) {
          items.push({
            type: PAYMENT_TYPE_BUY_PRODUCT,
            classId: effectiveClassId,
            productId: row.productId,
            productVariantId: variant?.id,
            description: getProductDisplayName(product, variant?.id),
            discountAmount: lineDiscountAmount > 0 ? lineDiscountAmount : undefined
          })
        }
      } else {
        const bundle = bundles.find(b => b.id === row.bundleId)
        if (!bundle) continue

        for (const item of row.items) {
          const product = products.find(p => p.id === item.productId)
          const variant = getProductVariant(product, item.productVariantId)

          if (!product) continue
          if (product.hasVariants && !variant) continue

          const retailUnitPrice = getProductUnitPrice(product, variant?.id)
          const effectiveUnitPrice = Math.max(0, retailUnitPrice - Number(item.bundleDiscountAmount || 0))
          const lineDiscountAmount = Math.max(0, retailUnitPrice - effectiveUnitPrice)
          const lineDiscountReason = lineDiscountAmount > 0 ? `Combo: ${bundle.name}` : undefined

          const quantity = Math.max(1, Number(item.quantity || 1))
          for (let index = 0; index < quantity; index += 1) {
            items.push({
              type: PAYMENT_TYPE_BUY_PRODUCT,
              classId: effectiveClassId,
              productId: item.productId,
              productVariantId: variant?.id,
              description: getProductDisplayName(product, variant?.id),
              discountAmount: lineDiscountAmount > 0 ? lineDiscountAmount : undefined,
              discountReason: lineDiscountReason
            })
          }
        }
      }
    }

    for (const row of otherFeeRows) {
      if (!row.description.trim() || Number(row.amount || 0) <= 0) continue

      items.push({
        type: PAYMENT_TYPE_OTHER,
        classId: effectiveClassId,
        amount: Number(row.amount),
        description: row.description.trim()
      })
    }

    return items
  }

  const submitPayment = async (items: ReturnType<typeof buildItems>, effectiveCollectorId: string, sendZaloConfirmation: boolean) => {
    try {
      setSubmitting(true)

      let transferProofImageUrl: string | undefined

      if (form.method === PAYMENT_METHOD_BANK_TRANSFER && proofFile) {
        setUploading(true)
        const uploadResponse = await paymentService.uploadTransferProof(proofFile)

        setUploading(false)

        if (!uploadResponse.success || !uploadResponse.data?.imageUrl) {
          showNotification(uploadResponse.message || 'Upload ảnh chuyển khoản thất bại.', 'error')

return
        }

        transferProofImageUrl = uploadResponse.data.imageUrl
      }

      const discountAmountVal = Number(form.discountAmount || 0)
      if (items.length === 1) {
        const single = items[0]

        const response = await paymentService.createPayment({
          studentId: form.studentId || null,
          classId: single.classId,
          type: single.type,
          amount: single.amount,
          description: single.description,
          forMonth: single.forMonth,
          forYear: single.forYear,
          examRegistrationId: single.examRegistrationId,
          productId: single.productId,
          productVariantId: single.productVariantId,
          discountAmount: discountAmountVal > 0 ? discountAmountVal : undefined,
          discountReason: discountAmountVal > 0 ? form.discountReason.trim() : undefined,
          buyerName: isGuest ? form.buyerName?.trim() || undefined : undefined,
          paymentDate: toLocalISOString(),
          method: form.method,
          transferProofImageUrl,
          collectedByUserId: effectiveCollectorId,
          sendZaloConfirmation
        })

        if (!response.success || !response.data?.receiptNumber) {
          showNotification(response.message || 'Tạo phiếu thu thất bại.', 'error')

return
        }

        clearPaymentInvoiceDraft(draftKey)
        setPreviewReceiptNumber(response.data.receiptNumber)
        setReceiptPreviewOpen(true)

return
      }

      const bulkResponse = await paymentService.createBulkPayment({
        studentId: form.studentId || null,
        paymentDate: new Date().toISOString(),
        method: form.method,
        transferProofImageUrl,
        collectedByUserId: effectiveCollectorId,
        sendZaloConfirmation,
        discountAmount: discountAmountVal > 0 ? discountAmountVal : undefined,
        discountReason: discountAmountVal > 0 ? form.discountReason.trim() : undefined,
        buyerName: isGuest ? form.buyerName?.trim() || undefined : undefined,
        items
      })

      const createdRows = Array.isArray(bulkResponse.data) ? bulkResponse.data : []
      const receiptNumber = createdRows[0]?.receiptNumber

      if (!bulkResponse.success || !receiptNumber) {
        showNotification(bulkResponse.message || 'Tạo phiếu thu thất bại.', 'error')

return
      }

      clearPaymentInvoiceDraft(draftKey)
      setPreviewReceiptNumber(receiptNumber)
      setReceiptPreviewOpen(true)
    } finally {
      setSubmitting(false)
      setUploading(false)
    }
  }

  const handleSubmit = async (sendZaloOverride?: boolean) => {
    const effectiveCollectorId = isAdmin ? form.collectedByUserId || auth?.user?.id : auth?.user?.id

    if (!effectiveCollectorId) {
      showNotification('Không xác định được người thu tiền.', 'error')

      return
    }

    if (!isGuest) {
      if (!form.classId) {
        showNotification('Vui lòng chọn lớp hiện tại.', 'error')

        return
      }

      if (!form.studentId) {
        showNotification('Vui lòng chọn học viên.', 'error')

        return
      }
    } else {
      if (productRows.length === 0 && otherFeeRows.length === 0) {
        showNotification('Thanh toán khách lẻ cần có ít nhất một sản phẩm hoặc khoản thu khác.', 'error')

        return
      }
    }

    if (form.tuitionEnabled) {
      const duplicatePeriods = new Set<string>()

      for (const entry of tuitionMonthSummaries) {
        const periodKey = `${entry.row.month}/${entry.row.year}`

        if (duplicatePeriods.has(periodKey)) {
          showNotification(`Đã chọn trùng học phí tháng ${periodKey}.`, 'error')

          return
        }

        duplicatePeriods.add(periodKey)

        if (!entry.quote) {
          showNotification(`Chưa tải được học phí tháng ${periodKey}.`, 'error')

          return
        }

        if (entry.quote.alreadyPaid) {
          showNotification(`Học phí tháng ${periodKey} đã thanh toán, không thể thu trùng.`, 'error')

          return
        }
      }

    }

    if (discountAmount > 0 && !form.discountReason.trim()) {
      showNotification('Vui lòng nhập lý do giảm trừ.', 'error')

      return
    }

    if (form.examEnabled && !form.selectedExamRegistrationId) {
      showNotification('Vui lòng chọn đăng ký thi cấp.', 'error')

      return
    }

    const reservedStock: Record<string, number> = {}

    for (const row of productRows) {
      if (row.type === 'product') {
        if (!row.productId) {
          showNotification('Vui lòng chọn sản phẩm.', 'error')

          return
        }

        const product = products.find(item => item.id === row.productId)

        if (!product) {
          showNotification('Sản phẩm không còn tồn tại trong hệ thống.', 'error')

          return
        }

        if (product.hasVariants && !row.productVariantId) {
          showNotification('Vui lòng chọn biến thể sản phẩm.', 'error')

          return
        }

        const key = `${row.productId}_${row.productVariantId || ''}`

        reservedStock[key] = (reservedStock[key] || 0) + Number(row.quantity || 0)

        if (Number(row.quantity || 0) < 1) {
          showNotification('Số lượng sản phẩm phải lớn hơn hoặc bằng 1.', 'error')

          return
        }
      } else {
        if (!row.bundleId) {
          showNotification('Vui lòng chọn combo.', 'error')

          return
        }

        const bundle = bundles.find(b => b.id === row.bundleId)

        if (!bundle) {
          showNotification('Combo không tồn tại.', 'error')

          return
        }

        for (const item of row.items) {
          const product = products.find(p => p.id === item.productId)

          if (!product) {
            showNotification('Sản phẩm trong combo không còn tồn tại.', 'error')

            return
          }

          if (product.hasVariants && !item.productVariantId) {
            showNotification(`Vui lòng chọn biến thể cho sản phẩm "${product.name}" trong combo.`, 'error')

            return
          }

          const key = `${item.productId}_${item.productVariantId || ''}`

          reservedStock[key] = (reservedStock[key] || 0) + Number(item.quantity || 0)
        }
      }
    }

    for (const [key, qty] of Object.entries(reservedStock)) {
      const [productId, variantId] = key.split('_')
      const product = products.find(p => p.id === productId)

      if (!product) continue

      const availableStock = getAvailableProductStock(product, variantId)

      if (availableStock <= 0) {
        showNotification(`Sản phẩm "${getProductDisplayName(product, variantId)}" đã hết hàng.`, 'error')

        return
      }

      if (qty > availableStock) {
        showNotification(`Tổng số lượng chọn của "${getProductDisplayName(product, variantId)}" (${qty}) vượt quá tồn kho hiện có (${availableStock}).`, 'error')

        return
      }
    }

    const items = buildItems()

    if (items.length === 0) {
      showNotification('Vui lòng chọn ít nhất một khoản thu.', 'error')

return
    }

    if (form.method === PAYMENT_METHOD_BANK_TRANSFER && !proofFile) {
      showNotification('Chuyển khoản bắt buộc có ảnh minh chứng.', 'error')

return
    }

    // if (sendZaloOverride === undefined && shouldSendZaloConfirmation && !studentHasZalo) {
    //   setZaloPromptOpen(true)
    //
    //     return
    // }

    await submitPayment(items, effectiveCollectorId, sendZaloOverride ?? (shouldSendZaloConfirmation && studentHasZalo))
  }

  return (
    <Stack spacing={4}>
      <Box className='flex items-center justify-between gap-3 flex-wrap'>
        <div>
          <Typography variant='h4'>Tạo phiếu thu</Typography>

        </div>
        <Button variant='outlined' onClick={() => router.push('/apps/invoice/collect')} startIcon={<i className='ri-arrow-left-line' />}>
          Quay lại trang thu tiền
        </Button>
      </Box>

      {loadingInit ? (
        <Box className='flex justify-center p-10'>
          <CircularProgress />
        </Box>
      ) : (
        <Grid container spacing={4}>
          <Grid size={{ xs: 12, lg: 8 }}>
            <Stack spacing={4}>
              <Card>
                <CardHeader title='Thông tin chung' />
                <CardContent>
                  <Grid container spacing={3}>
                    <Grid size={{ xs: 12 }}>
                      <FormControlLabel
                        control={
                          <Checkbox
                            checked={isGuest}
                            onChange={event => {
                              const checked = event.target.checked
                              setIsGuest(checked)
                              if (checked) {
                                tuitionTouchedRef.current = false
                                setTuitionQuotes({})
                                setTuitionMonths([createTuitionMonthRow()])
                                examTouchedRef.current = false
                                setForm(prev => ({
                                  ...prev,
                                  classId: prev.classId || classes[0]?.id || '',
                                  studentId: '',
                                  tuitionEnabled: false,
                                  examEnabled: false,
                                  selectedExamRegistrationId: '',
                                  discountAmount: '',
                                  discountReason: '',
                                  buyerName: ''
                                }))
                                setSelectedStudent(null)
                                setSelectedOneTimeFees({})
                              }
                            }}
                          />
                        }
                        label='Khách lẻ'
                      />
                    </Grid>
                    {isGuest && (
                      <>

                        <Grid size={{ xs: 12 }}>
                          <TextField
                            fullWidth
                            label='Họ tên người mua'
                            value={form.buyerName}
                            onChange={event =>
                              setForm(prev => ({
                                ...prev,
                                buyerName: event.target.value
                              }))
                            }
                          />
                        </Grid>
                      </>
                    )}
                    <Grid size={{ xs: 12, md: 6 }}>
                      <FormControl fullWidth>
                        <InputLabel>Lớp hiện tại</InputLabel>
                        <Select
                          label='Lớp hiện tại'
                          value={form.classId}
                          disabled={isGuest}
                          onChange={event => {
                            const classId = String(event.target.value)
                            tuitionTouchedRef.current = false
                            setTuitionQuotes({})
                            setTuitionMonths([createTuitionMonthRow()])
                            examTouchedRef.current = false
                            setForm(prev => ({
                              ...prev,
                              classId,
                              studentId: '',
                              tuitionEnabled: false,
                              discountAmount: '',
                              discountReason: '',
                              examEnabled: false,
                              selectedExamRegistrationId: ''
                            }))
                            setSelectedOneTimeFees({})
                          }}
                        >
                          {classes.map(item => (
                            <MenuItem key={item.id} value={item.id}>
                              {item.code}
                            </MenuItem>
                          ))}
                        </Select>

                      </FormControl>
                    </Grid>
                    <Grid size={{ xs: 12, md: 6 }}>
                      <FormControl fullWidth>
                        <InputLabel>Học viên</InputLabel>
                        <Select
                          label='Học viên'
                          value={form.studentId}
                          disabled={isGuest || !form.classId}
                          onChange={event => {
                            const studentId = String(event.target.value)
                            if (studentId === '') {
                              setSelectedStudent(null)
                              tuitionTouchedRef.current = false
                              setTuitionQuotes({})
                              setTuitionMonths([createTuitionMonthRow()])
                              examTouchedRef.current = false
                              setForm(prev => ({
                                ...prev,
                                studentId: '',
                                tuitionEnabled: false,
                                examEnabled: false,
                                selectedExamRegistrationId: '',
                                discountAmount: '',
                                discountReason: ''
                              }))
                              setSelectedOneTimeFees({})
                            } else {
                              const matched = students.find(item => item.id === studentId) || null
                              setSelectedStudent(matched)
                              tuitionTouchedRef.current = false
                              setTuitionQuotes({})
                              setTuitionMonths([createTuitionMonthRow()])
                              examTouchedRef.current = false
                              setForm(prev => ({
                                ...prev,
                                studentId,
                                tuitionEnabled: false,
                                discountAmount: '',
                                discountReason: '',
                                examEnabled: false,
                                selectedExamRegistrationId: ''
                              }))
                              setSelectedOneTimeFees({})
                            }
                          }}
                        >
                          <MenuItem value=''>
                            <em>Chọn học viên</em>
                          </MenuItem>
                          {students.map(item => (
                            <MenuItem key={item.id} value={item.id}>
                              {item.fullName}
                            </MenuItem>
                          ))}
                        </Select>
                      </FormControl>
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6, md: isAdmin ? 4 : 6 }}>
                      <FormControl fullWidth>
                        <InputLabel>Phương thức</InputLabel>
                        <Select
                          label='Phương thức'
                          value={String(form.method)}
                          onChange={event => setForm(prev => ({ ...prev, method: Number(event.target.value) }))}
                        >
                          <MenuItem value={String(PAYMENT_METHOD_CASH)}>Tiền mặt</MenuItem>
                          <MenuItem value={String(PAYMENT_METHOD_BANK_TRANSFER)}>Chuyển khoản</MenuItem>
                        </Select>
                      </FormControl>
                    </Grid>
                    {isAdmin ? (
                      <Grid size={{ xs: 12, md: 4 }}>
                        <FormControl fullWidth>
                          <InputLabel>Người thu</InputLabel>
                          <Select
                            label='Người thu'
                            value={form.collectedByUserId}
                            onChange={event => setForm(prev => ({ ...prev, collectedByUserId: String(event.target.value) }))}
                          >
                            {collectorOptions.map(item => (
                              <MenuItem key={item.id} value={item.id}>
                                {item.fullName}
                              </MenuItem>
                            ))}
                          </Select>
                        </FormControl>
                      </Grid>
                    ) : null}
                    <Grid size={{ xs: 12, md: isAdmin ? 12 : 12 }}>
                      <TextField fullWidth label='Ghi chú chung' value={form.note} onChange={event => setForm(prev => ({ ...prev, note: event.target.value }))} />
                    </Grid>
                    {form.method === PAYMENT_METHOD_BANK_TRANSFER && (


                      <Grid size={{ xs: 12 }}>
                        <Alert className="mb-3" severity='error'>Toàn bộ các loại hóa đơn theo phương thức Chuyển Khoản, bắt buộc số tiền CK = Tổng tiền biên lai + % thuế</Alert>
                        <Stack spacing={2}>
                          <Button component='label' variant='outlined' startIcon={uploading ? <CircularProgress size={16} /> : <i className='ri-image-add-line' />}>
                            Chọn ảnh minh chứng
                            <input hidden type='file' accept='image/*' onChange={handleProofFileChange} />
                          </Button>
                          {proofPreview && (
                            <Box component='img' src={proofPreview} alt='Minh chứng chuyển khoản' sx={{ width: 220, maxWidth: '100%', borderRadius: 1 }} />
                          )}
                        </Stack>
                      </Grid>
                    )}
                  </Grid>
                </CardContent>
              </Card>


              {form.studentId ? (
                <Card>
                  <CardHeader title='Học phí tháng' />
                <CardContent>
                  <Stack spacing={3}>
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={form.tuitionEnabled}
                          onChange={event => {
                            tuitionTouchedRef.current = true
                            setForm(prev => ({ ...prev, tuitionEnabled: event.target.checked }))
                          }}
                        />
                      }
                      label='Thu học phí tháng'
                    />
                    {tuitionDebtMonths.length > 0 && (
                      <Alert severity='warning'>
                        Học viên đang nợ phí sinh hoạt {tuitionDebtMonths.length} tháng:{' '}
                        <strong>{tuitionDebtMonths.map(item => item.label).join(', ')}</strong>.
                      </Alert>
                    )}
                    {form.tuitionEnabled && (
                      <Stack spacing={3}>
                        <Box className='flex justify-end'>
                          <Button variant='outlined' size='small' onClick={addTuitionMonth} startIcon={<i className='ri-add-line' />}>
                            Thêm học phí tháng
                          </Button>
                        </Box>
                        <Grid container spacing={3}>
                          {tuitionMonths.map(row => {
                            const quote = tuitionQuotes[row.id]
                            const periodLabel = `${row.month}/${row.year}`

                            return (
                              <Grid size={{ xs: 12 }} key={row.id}>
                                <Paper variant='outlined' className='p-3'>
                                  <Grid container spacing={3} alignItems='center'>
                                    <Grid size={{ xs: 12, md: 3 }}>
                                      <FormControl fullWidth>
                                        <InputLabel>Tháng</InputLabel>
                                        <Select
                                          label='Tháng'
                                          value={String(row.month)}
                                          onChange={event => updateTuitionMonth(row.id, { month: Number(event.target.value) })}
                                        >
                                          {Array.from({ length: 12 }, (_, index) => index + 1).map(month => (
                                            <MenuItem key={month} value={String(month)}>
                                              Tháng {month}
                                            </MenuItem>
                                          ))}
                                        </Select>
                                      </FormControl>
                                    </Grid>
                                    <Grid size={{ xs: 12, md: 3 }}>
                                      <FormControl fullWidth>
                                        <InputLabel>Năm</InputLabel>
                                        <Select
                                          label='Năm'
                                          value={String(row.year)}
                                          onChange={event => updateTuitionMonth(row.id, { year: Number(event.target.value) })}
                                        >
                                          {tuitionYearOptions.map(year => (
                                            <MenuItem key={year} value={String(year)}>
                                              {year}
                                            </MenuItem>
                                          ))}
                                        </Select>
                                      </FormControl>
                                    </Grid>
                                    <Grid size={{ xs: 12, md: 5 }}>
                                      {loadingQuote ? (
                                        <Alert severity='info'>Đang tính học phí...</Alert>
                                      ) : quote ? (
                                        <Stack spacing={0.5}>
                                          <Typography>Học phí gốc {periodLabel}: {formatCurrency(Number(quote.monthlyFee || 0))}</Typography>
                                          {Number(quote.suggestedDiscountAmount || 0) > 0 && (
                                            <Typography color='warning.main'>
                                              Giảm học phí đã duyệt: {formatCurrency(Number(quote.suggestedDiscountAmount || 0))}
                                            </Typography>
                                          )}
                                          <Typography color='primary.main' fontWeight={700}>
                                            Số tiền thu: {formatCurrency(Number(quote.finalAmount || 0))}
                                          </Typography>
                                          {quote.alreadyPaid ? <Alert severity='warning'>Học phí tháng này đã thanh toán.</Alert> : null}
                                        </Stack>
                                      ) : (
                                        <Alert severity='info'>Chọn lớp và học viên để tính học phí.</Alert>
                                      )}
                                    </Grid>
                                    <Grid size={{ xs: 12, md: 1 }} className='flex justify-end'>
                                      <IconButton color='error' onClick={() => removeTuitionMonth(row.id)} disabled={tuitionMonths.length === 1}>
                                        <i className='ri-delete-bin-line' />
                                      </IconButton>
                                    </Grid>
                                  </Grid>
                                </Paper>
                              </Grid>
                            )
                          })}
                        </Grid>
                      </Stack>
                    )}
                  </Stack>
                </CardContent>
              </Card>
              ) : null}

              <Card>
                <CardHeader title='Giảm trừ' />
                <CardContent>
                  <Grid container spacing={3}>
                    <Grid size={{ xs: 12, md: 6 }}>
                      <TextField
                        fullWidth
                        label='Số tiền giảm trừ'
                        type='number'
                        value={form.discountAmount}
                        onChange={event => setForm(prev => ({ ...prev, discountAmount: event.target.value }))}
                        placeholder='0'
                      />
                    </Grid>
                    <Grid size={{ xs: 12, md: 6 }}>
                      <TextField
                        fullWidth
                        label='Lý do giảm trừ'
                        value={form.discountReason}
                        onChange={event => setForm(prev => ({ ...prev, discountReason: event.target.value }))}
                        placeholder='Nhập lý do giảm trừ'
                      />
                    </Grid>
                  </Grid>
                </CardContent>
              </Card>

              {form.studentId && (loadingExamOptions || examFeeOptions.length > 0) ? (
                <Card>
                  <CardHeader title='Lệ phí thi cấp' />
                <CardContent>
                  <Stack spacing={3}>
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={form.examEnabled}
                          onChange={event => {
                            examTouchedRef.current = true
                            setForm(prev => ({ ...prev, examEnabled: event.target.checked }))
                          }}
                        />
                      }
                      label='Thu lệ phí thi cấp'
                    />
                    {form.examEnabled && (
                      <>
                        <FormControl fullWidth>
                          <InputLabel>Danh sách thi cấp</InputLabel>
                          <Select
                            label='Danh sách thi cấp'
                            value={form.selectedExamRegistrationId}
                            onChange={event => setForm(prev => ({ ...prev, selectedExamRegistrationId: String(event.target.value) }))}
                          >
                            {loadingExamOptions ? (
                              <MenuItem value=''>Đang tải...</MenuItem>
                            ) : examFeeOptions.length === 0 ? (
                              <MenuItem value=''>Không có đăng ký thi cấp hợp lệ</MenuItem>
                            ) : (
                              examFeeOptions.map(item => (
                                <MenuItem key={item.registrationId} value={item.registrationId}>
                                  {item.examSessionName} - {item.targetBeltLevelName} - {formatCurrency(Number(item.feeAmount || 0))}
                                </MenuItem>
                              ))
                            )}
                          </Select>
                        </FormControl>
                        {selectedExamOption && <Alert severity='info'>Mức thu lệ phí thi: {formatCurrency(examFeeAmount)}</Alert>}
                      </>
                    )}
                  </Stack>
                </CardContent>
              </Card>
              ) : null}

              {form.studentId && (loadingOneTimeFees || oneTimeFeeOptions.length > 0) ? (
                <Card>
                  <CardHeader title='Các loại phí cần thu' />
                <CardContent>
                  {loadingOneTimeFees ? (
                    <Alert severity='info'>Đang tải danh sách phí 1 lần...</Alert>
                  ) : (
                    <Stack spacing={2}>
                      {form.examEnabled && oneTimeFeeOptions.some(option => option.isRequiredForExam) ? (
                        <Alert severity='warning'>
                          Học viên đang có đăng ký thi cấp{selectedExamOption ? ` "${selectedExamOption.examSessionName}"` : ''}.
                          Các khoản phí bắt buộc trước khi thi sẽ luôn được tích.
                        </Alert>
                      ) : null}
                      {oneTimeFeeOptions.map(option => (
                        <Paper key={option.feeCode} variant='outlined' className='p-3'>
                          <FormControlLabel
                            control={
                              <Checkbox
                                checked={Boolean(selectedOneTimeFees[option.feeCode])}
                                onChange={event => handleToggleOneTimeFee(option, event.target.checked)}
                              />
                            }
                            label={`${option.feeName} - ${formatCurrency(Number(option.amount || 0))}${option.isRequiredForExam ? ' - Bắt buộc trước khi thi' : ''}`}
                          />
                        </Paper>
                      ))}
                    </Stack>
                  )}
                </CardContent>
              </Card>
              ) : null}

              <Card>
                <CardHeader
                  title='Mua sản phẩm'
                  subheader='Thêm loại sản phẩm là combo để được áp dụng giảm giá'
                  action={
                    <Stack direction='row' spacing={2}>
                      {bundles.length > 0 && (
                        <Button variant='outlined' size='small' onClick={addComboRow} startIcon={<i className='ri-add-line' />}>
                          Thêm combo
                        </Button>
                      )}
                      <Button variant='outlined' size='small' onClick={addProductRow} startIcon={<i className='ri-add-line' />}>
                        Thêm sản phẩm
                      </Button>
                    </Stack>
                  }
                />
                <CardContent >
                  {productRows.length === 0 ? (
                    <Alert severity='info'>Chưa có sản phẩm nào được chọn.</Alert>
                  ) : (
                    <Stack spacing={3}>
                      {productRows.map(row => {
                        if (row.type === 'product') {
                          const product = products.find(item => item.id === row.productId)
                          const variants = getActiveProductVariants(product)
                          const selectedVariant = getProductVariant(product, row.productVariantId)
                          const availableStock = getAvailableProductStock(product, row.productVariantId)
                          const unitPrice = getProductRowUnitPrice(product, row)
                          const rowTotal = unitPrice * Number(row.quantity || 0)
                          const isOutOfStock = Boolean(product) && availableStock <= 0

                          const productHasAvailableStock = product?.hasVariants
                            ? variants.some(variant => Number(variant.stockQuantity || 0) > 0)
                            : Number(product?.totalStockQuantity || 0) > 0

                          return (
                            <Stack spacing={2} key={row.id}>
                              <Grid container spacing={3} alignItems='flex-start'>
                                <Grid size={{ xs: 12, md: product?.hasVariants ? 4 : 6 }}>
                                  <FormControl fullWidth>
                                    <InputLabel>Sản phẩm</InputLabel>
                                    <Select
                                      label='Sản phẩm'
                                      value={row.productId}
                                      onChange={event => handleProductChange(row.id, String(event.target.value))}
                                    >
                                      {products.map(item => {
                                        const canSelect = item.hasVariants
                                          ? getActiveProductVariants(item).some(variant => Number(variant.stockQuantity || 0) > 0)
                                          : Number(item.totalStockQuantity || 0) > 0

                                        return (
                                          <MenuItem key={item.id} value={item.id} disabled={!canSelect}>
                                            {item.name}

                                            {!canSelect ? ' - Hết hàng' : ''}
                                          </MenuItem>
                                        )
                                      })}
                                    </Select>
                                  </FormControl>
                                </Grid>
                                {product?.hasVariants ? (
                                  <Grid size={{ xs: 12, md: 4 }}>
                                    <FormControl fullWidth>
                                      <InputLabel>Biến thể</InputLabel>
                                      <Select
                                        label='Biến thể'
                                        value={row.productVariantId}
                                        onChange={event => updateProductRow(row.id, { productVariantId: String(event.target.value), quantity: 1 })}
                                      >
                                        {variants.length === 0 ? (
                                          <MenuItem value=''>Chưa có biến thể</MenuItem>
                                        ) : (
                                          variants.map(variant => {
                                            const canSelect = Number(variant.stockQuantity || 0) > 0

                                            return (
                                              <MenuItem key={variant.id} value={variant.id} disabled={!canSelect}>
                                                {variant.label} - còn {Number(variant.stockQuantity || 0)}
                                                {!canSelect ? ' - Hết hàng' : ''}
                                              </MenuItem>
                                            )
                                          })
                                        )}
                                      </Select>
                                    </FormControl>
                                  </Grid>
                                ) : null}
                                <Grid size={{ xs: 12, md: 2 }}>
                                  <TextField
                                    fullWidth
                                    label='Số lượng'
                                    type='number'
                                    value={row.quantity}
                                    onChange={event => updateProductRow(row.id, { quantity: Number(event.target.value) })}
                                    inputProps={{ min: 1, max: availableStock > 0 ? availableStock : undefined }}
                                    helperText={
                                      row.productId
                                        ? isOutOfStock
                                          ? 'Vui lòng thông báo tới admin'
                                          : `Tồn kho còn lại: ${availableStock}`
                                        : 'Chọn sản phẩm để xem tồn kho'
                                    }
                                  />
                                </Grid>
                                <Grid size={{ xs: 10, md: product?.hasVariants ? 1 : 2 }}>
                                  <Typography color='primary.main' fontWeight={600} sx={{ pt: { md: 2 } }}>
                                    {formatCurrency(rowTotal)}
                                  </Typography>
                                </Grid>
                                <Grid size={{ xs: 2, md: 1 }}>
                                  <IconButton color='error' onClick={() => removeProductRow(row.id)}>
                                    <i className='ri-delete-bin-line' />
                                  </IconButton>
                                </Grid>
                              </Grid>

                              {row.productId && !productHasAvailableStock ? (
                                <Alert severity='warning'>Sản phẩm đã hết hàng. Vui lòng thông báo tới admin.</Alert>
                              ) : null}
                              {product?.hasVariants && row.productId && !row.productVariantId ? (
                                <Alert severity='info'>Sản phẩm này có biến thể, vui lòng chọn đúng biến thể trước khi tạo biên lai.</Alert>
                              ) : null}
                            </Stack>
                          )
                        } else {
                          const bundle = bundles.find(item => item.id === row.bundleId)
                          const comboItemsTotal = row.items.reduce((sum, item) => {
                            const product = products.find(p => p.id === item.productId)
                            if (!product) return sum
                            const price = Math.max(0, getProductUnitPrice(product, item.productVariantId) - item.bundleDiscountAmount)
                            return sum + price * item.quantity
                          }, 0)

                          return (
                            <Paper variant='outlined' className='p-4' sx={{ width: '100%', mb: 2 }} key={row.id}>
                              <Grid container spacing={3} alignItems='center' sx={{ mb: 3 }}>
                                <Grid size={{ xs: 12, md: 8 }}>
                                  <FormControl fullWidth>
                                    <InputLabel>Chọn Combo sản phẩm</InputLabel>
                                    <Select
                                      label='Chọn Combo sản phẩm'
                                      value={row.bundleId}
                                      onChange={event => handleComboChange(row.id, String(event.target.value))}
                                    >
                                      <MenuItem value=''>Chọn combo</MenuItem>
                                      {bundles.map(bundleOption => (
                                        <MenuItem key={bundleOption.id} value={bundleOption.id}>
                                          {bundleOption.name} - giảm {formatCurrency(bundleOption.items.reduce((sum, item) => sum + Number(item.discountAmount || 0) * Number(item.quantity || 0), 0))}
                                        </MenuItem>
                                      ))}
                                    </Select>
                                  </FormControl>
                                </Grid>
                                <Grid size={{ xs: 12, md: 3 }} className='flex items-center'>
                                  <Typography variant='subtitle1' color='primary.main' fontWeight={700}>
                                    Tổng combo: {formatCurrency(comboItemsTotal)}
                                  </Typography>
                                </Grid>
                                <Grid size={{ xs: 12, md: 1 }} className='flex justify-end'>
                                  <IconButton color='error' onClick={() => removeProductRow(row.id)}>
                                    <i className='ri-delete-bin-line' />
                                  </IconButton>
                                </Grid>
                              </Grid>

                              {row.items.length > 0 && (
                                <Stack spacing={2} sx={{ pl: { xs: 2, md: 4 }, borderLeft: '2px solid', borderColor: 'divider' }}>
                                  <Typography variant='body2' fontWeight={600} color='text.secondary'>
                                    Danh sách sản phẩm trong combo:
                                  </Typography>
                                  {row.items.map(item => {
                                    const product = products.find(p => p.id === item.productId)
                                    const variants = getActiveProductVariants(product)
                                    const selectedVariant = getProductVariant(product, item.productVariantId)
                                    const availableStock = getAvailableProductStock(product, item.productVariantId)
                                    const unitPrice = Math.max(0, getProductUnitPrice(product, item.productVariantId) - item.bundleDiscountAmount)
                                    const rowTotal = unitPrice * item.quantity
                                    const isOutOfStock = Boolean(product) && availableStock <= 0

                                    return (
                                      <Grid container spacing={3} key={item.productId} alignItems='center'>
                                        <Grid size={{ xs: 12, md: product?.hasVariants ? 4 : 6 }}>
                                          <TextField
                                            fullWidth
                                            label='Sản phẩm'
                                            value={product?.name || ''}
                                            InputProps={{ readOnly: true }}
                                          />
                                        </Grid>
                                        {product?.hasVariants ? (
                                          <Grid size={{ xs: 12, md: 4 }}>
                                            <FormControl fullWidth>
                                              <InputLabel>Biến thể</InputLabel>
                                              <Select
                                                label='Biến thể'
                                                value={item.productVariantId}
                                                onChange={event => handleComboVariantChange(row.id, item.productId, String(event.target.value))}
                                              >
                                                {variants.length === 0 ? (
                                                  <MenuItem value=''>Chưa có biến thể</MenuItem>
                                                ) : (
                                                  variants.map(variant => {
                                                    const canSelect = Number(variant.stockQuantity || 0) > 0
                                                    return (
                                                      <MenuItem key={variant.id} value={variant.id} disabled={!canSelect}>
                                                        {variant.label} - {formatCurrency(Number(product.unitPrice || 0) + Number(variant.additionalPrice || 0))} - còn {Number(variant.stockQuantity || 0)}
                                                        {!canSelect ? ' - Hết hàng' : ''}
                                                      </MenuItem>
                                                    )
                                                  })
                                                )}
                                              </Select>
                                            </FormControl>
                                          </Grid>
                                        ) : null}
                                        <Grid size={{ xs: 12, md: 2 }}>
                                          <TextField
                                            fullWidth
                                            label='Số lượng'
                                            type='number'
                                            value={item.quantity}
                                            InputProps={{ readOnly: true }}
                                            helperText={
                                              isOutOfStock
                                                ? 'Hết hàng. Vui lòng báo tới admin'
                                                : `Tồn kho: ${availableStock}`
                                            }
                                          />
                                        </Grid>
                                        <Grid size={{ xs: 12, md: product?.hasVariants ? 2 : 2 }}>
                                          <Stack spacing={0.5}>
                                            <Typography variant='caption' color='text.secondary' sx={{ textDecoration: 'line-through' }}>
                                              Gốc: {formatCurrency(getProductUnitPrice(product, item.productVariantId))}
                                            </Typography>
                                            <Typography color='primary.main' fontWeight={600}>
                                              {formatCurrency(rowTotal)}
                                            </Typography>
                                          </Stack>
                                        </Grid>
                                      </Grid>
                                    )
                                  })}
                                </Stack>
                              )}
                            </Paper>
                          )
                        }
                      })}
                    </Stack>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader
                  title='Phí khác'
                  action={
                    <Button variant='outlined' size='small' onClick={addOtherFeeRow} startIcon={<i className='ri-add-line' />}>
                      Thêm khoản phí
                    </Button>
                  }
                />
                <CardContent>
                  {otherFeeRows.length === 0 ? (
                    <Alert severity='info'>Chưa có khoản phí khác nào.</Alert>
                  ) : (
                    <Stack spacing={3}>
                      {otherFeeRows.map(row => (
                        <Grid container spacing={3} key={row.id} alignItems='center'>
                          <Grid size={{ xs: 12, md: 7 }}>
                            <TextField fullWidth label='Mô tả khoản thu' value={row.description} onChange={event => updateOtherFeeRow(row.id, { description: event.target.value })} />
                          </Grid>
                          <Grid size={{ xs: 10, md: 4 }}>
                            <TextField fullWidth label='Số tiền' type='number' value={row.amount} onChange={event => updateOtherFeeRow(row.id, { amount: Number(event.target.value) })} />
                          </Grid>
                          <Grid size={{ xs: 2, md: 1 }}>
                            <IconButton color='error' onClick={() => removeOtherFeeRow(row.id)}>
                              <i className='ri-delete-bin-line' />
                            </IconButton>
                          </Grid>
                        </Grid>
                      ))}
                    </Stack>
                  )}
                </CardContent>
              </Card>
            </Stack>
          </Grid>

          <Grid size={{ xs: 12, lg: 4 }}>
            <Card>
              <CardHeader title='Tổng hợp biên lai' />
              <CardContent>
                <Stack spacing={2}>
                  <Paper variant='outlined' className='p-4'>
                    <Stack spacing={1.5}>
                      <Typography variant='subtitle1' className='font-medium'>
                        Thông tin học viên
                      </Typography>
                      <div className='flex items-center justify-between gap-3'>
                        <Typography color='text.secondary'>Họ tên</Typography>
                        <Typography fontWeight={600} className='text-right'>
                          {selectedStudent?.fullName || (isGuest ? 'Khách lẻ' : (form.classId && !form.studentId ? 'Khách lẻ' : '-'))}
                        </Typography>
                      </div>
                      <div className='flex items-center justify-between gap-3'>
                        <Typography color='text.secondary'>Cấp đai hiện tại</Typography>
                        <Typography className='text-right'>{selectedStudent?.beltLevelName || '-'}</Typography>
                      </div>
                      <div className='flex items-center justify-between gap-3'>
                        <Typography color='text.secondary'>Lớp học</Typography>
                        <Typography className='text-right'>{selectedClass?.name || draftInfo?.className || '-'}</Typography>
                      </div>
                    </Stack>
                    {/*{!studentHasZalo && (*/}
                    {/*  <Alert severity='warning'>Chưa liên kết zalo, sẽ KHÔNG nhận được biên lai</Alert>*/}

                    {/*)}*/}
                  </Paper>
                  <div className='flex items-center justify-between'>
                    <Typography color='text.secondary'>Học phí</Typography>
                    <Typography>{form.tuitionEnabled ? formatCurrency(tuitionPayableAmount) : '-'}</Typography>
                  </div>
                  <div className='flex items-center justify-between'>
                    <Typography color='text.secondary'>Lệ phí thi</Typography>
                    <Typography>{form.examEnabled ? formatCurrency(examFeeAmount) : '-'}</Typography>
                  </div>
                  <div className='flex items-center justify-between'>
                    <Typography color='text.secondary'>Phí 1 lần</Typography>
                    <Typography>{oneTimeFeeTotal > 0 ? formatCurrency(oneTimeFeeTotal) : '-'}</Typography>
                  </div>
                  <div className='flex items-center justify-between'>
                    <Typography color='text.secondary'>Sản phẩm</Typography>
                    <Typography>{productTotal > 0 ? formatCurrency(productTotal) : '-'}</Typography>
                  </div>
                  <div className='flex items-center justify-between'>
                    <Typography color='text.secondary'>Phí khác</Typography>
                    <Typography>{otherFeeTotal > 0 ? formatCurrency(otherFeeTotal) : '-'}</Typography>
                  </div>
                  <Divider />
                  <div className='flex items-center justify-between'>
                    <Typography color='text.secondary' fontWeight={500}>Tổng cộng</Typography>
                    <Typography fontWeight={600}>{formatCurrency(invoiceTotalGrossAmount)}</Typography>
                  </div>
                  {discountAmount > 0 && (
                    <div className='flex items-center justify-between'>
                      <Typography color='warning.main'>Giảm trừ hóa đơn</Typography>
                      <Typography color='warning.main'>-{formatCurrency(discountAmount)}</Typography>
                    </div>
                  )}
                  <Divider />
                  <div className='flex items-center justify-between'>
                    <Typography variant='h6'>Tổng thanh toán</Typography>
                    <Typography variant='h5' color='primary.main'>
                      {formatCurrency(grandTotal)}
                    </Typography>
                  </div>
                  <Button
                    fullWidth
                    variant='contained'
                    size='large'
                    disabled={submitting || buildItems().length === 0}
                    onClick={() => void handleSubmit()}
                    startIcon={submitting ? <CircularProgress size={18} color='inherit' /> : <i className='ri-secure-payment-line' />}
                  >
                    Tạo biên lai
                  </Button>
                </Stack>
              </CardContent>
            </Card>
          </Grid>
        </Grid>
      )}

      {/*<StudentZaloLinkPromptDialog*/}
      {/*  open={zaloPromptOpen}*/}
      {/*  student={selectedStudent}*/}
      {/*  skipLabel='Bỏ qua'*/}
      {/*  message='Học viên chưa liên kết Zalo để nhận thông báo đóng học phí. Vui lòng liên kết để nhận thông báo, hoặc bỏ qua nếu không cần.'*/}
      {/*  onClose={() => setZaloPromptOpen(false)}*/}
      {/*  onSkip={() => {*/}
      {/*    setZaloPromptOpen(false)*/}
      {/*    void handleSubmit(false)*/}
      {/*  }}*/}
      {/*  onLinked={updatedStudent => {*/}
      {/*    setStudents(prev => prev.map(item => (item.id === updatedStudent.id ? updatedStudent : item)))*/}
      {/*    setSelectedStudent(updatedStudent)*/}
      {/*    setZaloPromptOpen(false)*/}
      {/*    void handleSubmit(true)*/}
      {/*  }}*/}
      {/*/>*/}

      <ReceiptPreviewDialog
        open={receiptPreviewOpen}
        receiptNumber={previewReceiptNumber}
        onClose={() => {
          setReceiptPreviewOpen(false)
          setPreviewReceiptNumber(null)
          resetForm()
          router.replace('/apps/invoice/add')
        }}
      />
    </Stack>
  )
}

export default PaymentInvoiceCreateView
