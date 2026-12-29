'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'

// MUI Imports
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import CircularProgress from '@mui/material/CircularProgress'
import FormControl from '@mui/material/FormControl'
import InputLabel from '@mui/material/InputLabel'
import MenuItem from '@mui/material/MenuItem'
import Select from '@mui/material/Select'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'

// Service Imports
import menuAdminService, {
  type RbacAuditEndpointItem,
  type RbacAuditResult,
  type RbacAuditStatus
} from '@/services/menuAdminService'

// Context Imports
import { useNotification } from '@/contexts/notificationContext'

// Cấu hình hiển thị theo trạng thái audit (khớp với RbacAuditService phía backend)
const STATUS_CONFIG: Record<RbacAuditStatus, { label: string; color: 'success' | 'error' | 'warning' | 'info'; chipOrder: number }> = {
  BlockedNoRole: { label: 'Bị chặn 403 (permission chưa có role)', color: 'error', chipOrder: 0 },
  Unmapped: { label: 'Chưa kiểm soát theo role', color: 'warning', chipOrder: 1 },
  Unknown: { label: 'Không xác định', color: 'info', chipOrder: 2 },
  Ok: { label: 'Đã phân quyền', color: 'success', chipOrder: 3 }
}

const STATUS_OPTIONS: RbacAuditStatus[] = ['BlockedNoRole', 'Unmapped', 'Unknown', 'Ok']

const emptySummary = { totalEndpoints: 0, ok: 0, blockedNoRole: 0, unmapped: 0, unknown: 0 }

const RbacAuditPanel = () => {
  const { showNotification } = useNotification()
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<RbacAuditResult | null>(null)
  const [statusFilter, setStatusFilter] = useState<RbacAuditStatus | ''>('')
  const [keyword, setKeyword] = useState('')

  const loadAudit = useCallback(async () => {
    setLoading(true)

    const response = await menuAdminService.getRbacAudit()

    if (response.success && response.data) {
      setResult(response.data)
    } else {
      showNotification(response.message || 'Không thể kiểm tra phân quyền API.', 'error')
    }

    setLoading(false)
  }, [showNotification])

  useEffect(() => {
    loadAudit()
  }, [loadAudit])

  const summary = result?.summary ?? emptySummary

  const filteredEndpoints = useMemo(() => {
    const list = result?.endpoints || []
    const search = keyword.trim().toLowerCase()

    return list.filter(item => {
      if (statusFilter && item.status !== statusFilter) return false
      if (!search) return true

      return (
        item.api.toLowerCase().includes(search) ||
        item.method.toLowerCase().includes(search) ||
        (item.functionCode || '').toLowerCase().includes(search) ||
        (item.functionName || '').toLowerCase().includes(search)
      )
    })
  }, [result, statusFilter, keyword])

  if (loading && !result) {
    return (
      <Box className='flex justify-center items-center p-12'>
        <CircularProgress />
      </Box>
    )
  }

  return (
    <>
      <Box className='flex items-center gap-3 mb-4 flex-wrap'>
        <Chip label={`Tổng số endpoint: ${summary.totalEndpoints}`} variant='tonal' color='primary' />
        <Chip label={`Đã phân quyền: ${summary.ok}`} color='success' variant='tonal' />
        <Chip label={`Bị chặn 403 (permission chưa có role): ${summary.blockedNoRole}`} color='error' variant='tonal' />
        <Chip label={`Chưa kiểm soát theo role: ${summary.unmapped}`} color='warning' variant='tonal' />
        <Chip label={`Không xác định: ${summary.unknown}`} color='info' variant='tonal' />
        <Button variant='outlined' startIcon={<i className='ri-refresh-line' />} onClick={loadAudit} disabled={loading}>
          {loading ? 'Đang kiểm tra...' : 'Kiểm tra lại'}
        </Button>
      </Box>

      {summary.blockedNoRole > 0 && (
        <Alert severity='error' className='mb-3'>
          Có <strong>{summary.blockedNoRole}</strong> API có function đã gán permission nhưng permission chưa được
          giao cho role nào — mọi request sẽ bị chặn 403. Hãy gán role cho permission tương ứng trong tab &quot;Phân quyền Role&quot;.
        </Alert>
      )}

      {summary.unmapped > 0 && (
        <Alert severity='warning' className='mb-3'>
          Có <strong>{summary.unmapped}</strong> API chưa được kiểm soát theo role (chưa đăng ký trong bảng Functions,
          hoặc đã đăng ký nhưng chưa gán permission) — hiện chỉ yêu cầu đăng nhập. Nếu muốn siết chặt, hãy đăng ký và
          gán permission trong tab &quot;Quản lý Function&quot;.
        </Alert>
      )}

      <Box className='flex items-center gap-3 mb-4 flex-wrap'>
        <TextField
          size='small'
          label='Tìm kiếm API / function'
          value={keyword}
          onChange={event => setKeyword(event.target.value)}
          sx={{ minWidth: 280 }}
        />
        <FormControl size='small' sx={{ minWidth: 260 }}>
          <InputLabel>Trạng thái</InputLabel>
          <Select
            value={statusFilter}
            label='Trạng thái'
            onChange={event => setStatusFilter(event.target.value as RbacAuditStatus | '')}
          >
            <MenuItem value=''>Tất cả</MenuItem>
            {STATUS_OPTIONS.map(status => (
              <MenuItem key={status} value={status}>
                {STATUS_CONFIG[status].label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      </Box>

      <div className='overflow-x-auto'>
        <table className='w-full text-sm border-collapse'>
          <thead>
            <tr className='bg-action-hover'>
              <th className='p-3 text-left min-w-[90px]'>Method</th>
              <th className='p-3 text-left min-w-[260px]'>API</th>
              <th className='p-3 text-left min-w-[220px]'>Chức năng (Function)</th>
              <th className='p-3 text-left min-w-[180px]'>Trạng thái</th>
              <th className='p-3 text-left min-w-[160px]'>Vai trò</th>
              <th className='p-3 text-left min-w-[280px]'>Ghi chú</th>
            </tr>
          </thead>
          <tbody>
            {filteredEndpoints.length === 0 ? (
              <tr className='border-t'>
                <td colSpan={6} className='text-center p-6'>
                  <Typography variant='body2' color='text.secondary'>
                    {result ? 'Không có endpoint nào khớp bộ lọc.' : 'Chưa có dữ liệu kiểm tra.'}
                  </Typography>
                </td>
              </tr>
            ) : (
              filteredEndpoints
                .slice()
                .sort((a, b) => STATUS_CONFIG[a.status].chipOrder - STATUS_CONFIG[b.status].chipOrder || a.api.localeCompare(b.api))
                .map((item: RbacAuditEndpointItem, index) => (
                  <tr key={`${item.method}-${item.api}-${index}`} className={`border-t ${index % 2 ? 'bg-action-hover' : ''}`}>
                    <td className='p-3'>
                      <Chip label={item.method} size='small' variant='outlined' />
                    </td>
                    <td className='p-3'>
                      <Typography variant='body2' className='font-mono'>
                        {item.api}
                      </Typography>
                    </td>
                    <td className='p-3'>
                      {item.functionName || item.functionCode ? (
                        <>
                          <Typography variant='body2'>{item.functionName || '-'}</Typography>
                          <Typography variant='caption' color='text.secondary'>
                            {item.functionCode || ''}
                          </Typography>
                        </>
                      ) : (
                        <Typography variant='body2' color='text.secondary'>
                          -
                        </Typography>
                      )}
                    </td>
                    <td className='p-3'>
                      <Chip
                        label={STATUS_CONFIG[item.status]?.label || item.status}
                        size='small'
                        color={STATUS_CONFIG[item.status]?.color || 'default'}
                        variant='tonal'
                      />
                    </td>
                    <td className='p-3'>
                      <Box className='flex flex-wrap gap-1'>
                        {item.roles?.length ? (
                          item.roles.map(roleName => (
                            <Chip key={roleName} label={roleName} size='small' color='info' variant='tonal' />
                          ))
                        ) : (
                          <Typography variant='body2' color='text.secondary'>
                            -
                          </Typography>
                        )}
                      </Box>
                    </td>
                    <td className='p-3'>
                      <Typography variant='caption' color='text.secondary'>
                        {item.message}
                      </Typography>
                    </td>
                  </tr>
                ))
            )}
          </tbody>
        </table>
      </div>
    </>
  )
}

export default RbacAuditPanel