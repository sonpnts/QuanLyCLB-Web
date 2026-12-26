'use client'

// React Imports
import { useCallback, useEffect, useState, useMemo } from 'react'

// MUI Imports
import Card from '@mui/material/Card'
import CardHeader from '@mui/material/CardHeader'
import Button from '@mui/material/Button'
import Typography from '@mui/material/Typography'
import IconButton from '@mui/material/IconButton'
import Chip from '@mui/material/Chip'
import Box from '@mui/material/Box'
import Dialog from '@mui/material/Dialog'
import DialogTitle from '@mui/material/DialogTitle'
import DialogContent from '@mui/material/DialogContent'
import DialogActions from '@mui/material/DialogActions'
import TextField from '@mui/material/TextField'
import Grid from '@mui/material/Grid2'
import Tooltip from '@mui/material/Tooltip'

// Third-party Imports
import { createColumnHelper, flexRender, getCoreRowModel, useReactTable } from '@tanstack/react-table'
import type { FilterFn } from '@tanstack/react-table'

// Type Imports
import type { RoleType, GetRolesParams } from '@/services/roleService'

// Service Imports
import roleService, { isProtectedRoleName } from '@/services/roleService'

// Context Imports
import { useNotification } from '@/contexts/notificationContext'

// Column Helper
const columnHelper = createColumnHelper<RoleType>()

const RoleManagementTable = () => {
  // States
  const [data, setData] = useState<RoleType[]>([])
  const [filteredData, setFilteredData] = useState<RoleType[]>([])
  const [loading, setLoading] = useState(false)
  const [filterParams, setFilterParams] = useState<GetRolesParams>({})
  const [addRoleOpen, setAddRoleOpen] = useState(false)
  const [editRoleOpen, setEditRoleOpen] = useState(false)
  const [selectedRole, setSelectedRole] = useState<RoleType | null>(null)

  // Form states
  const [roleName, setRoleName] = useState('')
  const [roleDescription, setRoleDescription] = useState('')
  const [keyword, setKeyword] = useState('')

  // Notification Hook
  const { showNotification } = useNotification()

  // Load roles
  useEffect(() => {
    const loadRoles = async () => {
      try {
        setLoading(true)
        const response = await roleService.getRoles(filterParams)

        if (response.success && response.data) {
          setData(response.data)
          setFilteredData(response.data)
        } else {
          showNotification(response.message || 'Không thể tải danh sách vai trò.', 'error')
        }
      } catch (error) {
        console.error('Error loading roles:', error)
        showNotification('Đã có lỗi khi tải vai trò.', 'error')
      } finally {
        setLoading(false)
      }
    }

    loadRoles()
  }, [filterParams, showNotification])

  // Handle filter change
  const handleFilterChange = (newParams: Partial<GetRolesParams>) => {
    setFilterParams(prev => ({ ...prev, ...newParams }))
  }

  // Handle create role
  const handleCreateRole = async () => {
    // Chặn phía client tên vai trò hệ thống (backend cũng chặn, hiển thị thêm thông báo sớm)
    if (isProtectedRoleName(roleName)) {
      showNotification(`Tên vai trò "${roleName.trim()}" là vai trò hệ thống, không thể tạo mới.`, 'warning')

      return
    }

    try {
      setLoading(true)

      const response = await roleService.createRole({
        name: roleName,
        description: roleDescription || undefined
      })

      if (response.success && response.data) {
        setData([response.data, ...data])
        setFilteredData([response.data, ...data])
        showNotification('Tạo vai trò thành công.', 'success')
        setAddRoleOpen(false)
        setRoleName('')
        setRoleDescription('')
      } else {
        showNotification(response.message || 'Không thể tạo vai trò.', 'error')
      }
    } catch (error) {
      console.error('Error creating role:', error)
      showNotification('Đã có lỗi khi tạo vai trò.', 'error')
    } finally {
      setLoading(false)
    }
  }

  // Handle update role
  const handleUpdateRole = async () => {
    if (!selectedRole) return

    // Không cho đổi tên thành tên vai trò hệ thống (tránh leo thang đặc quyền)
    if (isProtectedRoleName(roleName) && roleName.trim().toLowerCase() !== selectedRole.name.toLowerCase()) {
      showNotification(`Không thể đổi tên thành vai trò hệ thống "${roleName.trim()}".`, 'warning')

      return
    }

    try {
      setLoading(true)

      const response = await roleService.updateRole(selectedRole.id, {
        name: roleName,
        description: roleDescription || undefined
      })

      if (response.success && response.data) {
        setData(prevData => prevData.map(role => (role.id === selectedRole.id ? response.data! : role)))
        setFilteredData(prevData => prevData.map(role => (role.id === selectedRole.id ? response.data! : role)))
        showNotification('Cập nhật vai trò thành công.', 'success')
        setEditRoleOpen(false)
        setSelectedRole(null)
        setRoleName('')
        setRoleDescription('')
      } else {
        showNotification(response.message || 'Không thể cập nhật vai trò.', 'error')
      }
    } catch (error) {
      console.error('Error updating role:', error)
      showNotification('Đã có lỗi khi cập nhật vai trò.', 'error')
    } finally {
      setLoading(false)
    }
  }

  // Handle delete role
  const handleDeleteRole = useCallback(async (role: RoleType) => {
    if (!role.canDelete) {
      showNotification(
        role.isSystemRole
          ? `Vai trò hệ thống "${role.displayName}" không thể xóa được.`
          : 'Vai trò này không thể xóa.',
        'warning'
      )

      return
    }

    try {
      setLoading(true)
      const response = await roleService.deleteRole(role.id)

      if (response.success) {
        setData(prevData => prevData.filter(item => item.id !== role.id))
        setFilteredData(prevData => prevData.filter(item => item.id !== role.id))
        showNotification('Xóa vai trò thành công.', 'success')
      } else {
        showNotification(response.message || 'Không thể xóa vai trò.', 'error')
      }
    } catch (error) {
      console.error('Error deleting role:', error)
      showNotification('Đã có lỗi khi xóa vai trò.', 'error')
    } finally {
      setLoading(false)
    }
  }, [showNotification])

  // Handle edit role
  const handleEditRole = useCallback((role: RoleType) => {
    if (!role.canEdit) {
      showNotification(
        role.isSystemRole
          ? `Vai trò hệ thống "${role.displayName}" không thể chỉnh sửa hoặc đổi tên.`
          : 'Vai trò này không thể chỉnh sửa.',
        'warning'
      )

      return
    }

    setSelectedRole(role)
    setRoleName(role.name)
    setRoleDescription(role.description || '')
    setEditRoleOpen(true)
  }, [showNotification])

  // Columns
  const columns = useMemo(
    () => [
      columnHelper.accessor('name', {
        header: 'Tên vai trò',
        cell: ({ row }) => (
          <Box className='flex items-center gap-2 flex-wrap'>
            <Box>
              <Typography variant='body2' className='font-medium'>
                {row.original.displayName || row.original.name}
              </Typography>
              {row.original.displayName && row.original.displayName !== row.original.name && (
                <Typography variant='caption' color='text.secondary'>
                  {row.original.name}
                </Typography>
              )}
            </Box>
            {row.original.isSystemRole && (
              <Chip label='Hệ thống' size='small' color='primary' variant='tonal' />
            )}
          </Box>
        )
      }),
      columnHelper.accessor('description', {
        header: 'Mô tả',
        cell: ({ row }) => <Typography variant='body2'>{row.original.description || '-'}</Typography>
      }),
      columnHelper.display({
        id: 'actions',
        header: 'Thao tác',
        cell: ({ row }) => (
          <Box className='flex items-center gap-2'>
            <Tooltip
              title={row.original.canEdit ? '' : 'Vai trò hệ thống không thể chỉnh sửa'}
            >
              <span>
                <IconButton
                  size='small'
                  onClick={() => handleEditRole(row.original)}
                  color='primary'
                  disabled={!row.original.canEdit}
                >
                  <i className='ri-edit-line text-xl' />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip
              title={row.original.canDelete ? '' : 'Vai trò hệ thống không thể xóa'}
            >
              <span>
                <IconButton
                  size='small'
                  onClick={() => handleDeleteRole(row.original)}
                  color='error'
                  disabled={!row.original.canDelete}
                >
                  <i className='ri-delete-bin-7-line text-xl' />
                </IconButton>
              </span>
            </Tooltip>
          </Box>
        )
      })
    ],
    [handleDeleteRole, handleEditRole]
  )

  // Table
  const fuzzyFilter: FilterFn<any> = () => true

  const table = useReactTable({
    data: filteredData,
    columns,
    filterFns: {
      fuzzy: fuzzyFilter
    },
    getCoreRowModel: getCoreRowModel()
  })

  return (
    <>
      <Card>
        <CardHeader
          title='Quản lý vai trò'
          action={
            <Button variant='contained' onClick={() => setAddRoleOpen(true)}>
              Thêm vai trò mới
            </Button>
          }
        />
        <div className='p-5'>
          <Grid container spacing={4} className='mb-4'>
            <Grid size={{ xs: 12, sm: 6, md: 4 }}>
              <TextField
                fullWidth
                label='Tìm kiếm'
                value={keyword}
                onChange={e => {
                  setKeyword(e.target.value)
                  handleFilterChange({ Keyword: e.target.value || undefined })
                }}
                placeholder='Tìm kiếm theo tên vai trò...'
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 4 }}>
              <Button
                variant='outlined'
                onClick={() => {
                  setKeyword('')
                  setFilterParams({})
                  setFilteredData(data)
                }}
                fullWidth
              >
                Xóa bộ lọc
              </Button>
            </Grid>
          </Grid>

          {filteredData.length > 0 ? (
            <div className='overflow-x-auto'>
              <table className='w-full'>
                <thead>
                  {table.getHeaderGroups().map(headerGroup => (
                    <tr key={headerGroup.id}>
                      {headerGroup.headers.map(header => (
                        <th key={header.id} className='p-4 text-left'>
                          {header.isPlaceholder
                            ? null
                            : flexRender(header.column.columnDef.header, header.getContext())}
                        </th>
                      ))}
                    </tr>
                  ))}
                </thead>
                <tbody>
                  {table.getRowModel().rows.map(row => (
                    <tr key={row.id} className='border-t'>
                      {row.getVisibleCells().map(cell => (
                        <td key={cell.id} className='p-4'>
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Box className='text-center py-8'>
              <Typography variant='body1' color='text.secondary'>
                Chưa có vai trò nào
              </Typography>
            </Box>
          )}
        </div>
      </Card>

      {/* Add Role Dialog */}
      <Dialog open={addRoleOpen} onClose={() => setAddRoleOpen(false)} maxWidth='sm' fullWidth>
        <DialogTitle>Thêm vai trò mới</DialogTitle>
        <DialogContent>
          <Box className='flex flex-col gap-4 pt-4'>
            <TextField
              fullWidth
              label='Tên vai trò'
              value={roleName}
              onChange={e => setRoleName(e.target.value)}
              required
            />
            <TextField
              fullWidth
              label='Mô tả'
              value={roleDescription}
              onChange={e => setRoleDescription(e.target.value)}
              multiline
              rows={3}
            />
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAddRoleOpen(false)}>Hủy</Button>
          <Button onClick={handleCreateRole} variant='contained' disabled={loading || !roleName}>
            {loading ? 'Đang tạo...' : 'Tạo vai trò'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Edit Role Dialog */}
      <Dialog open={editRoleOpen} onClose={() => setEditRoleOpen(false)} maxWidth='sm' fullWidth>
        <DialogTitle>Chỉnh sửa vai trò</DialogTitle>
        <DialogContent>
          <Box className='flex flex-col gap-4 pt-4'>
            <TextField
              fullWidth
              label='Tên vai trò'
              value={roleName}
              onChange={e => setRoleName(e.target.value)}
              required
            />
            <TextField
              fullWidth
              label='Mô tả'
              value={roleDescription}
              onChange={e => setRoleDescription(e.target.value)}
              multiline
              rows={3}
            />
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditRoleOpen(false)}>Hủy</Button>
          <Button onClick={handleUpdateRole} variant='contained' disabled={loading || !roleName}>
            {loading ? 'Đang cập nhật...' : 'Cập nhật vai trò'}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  )
}

export default RoleManagementTable


