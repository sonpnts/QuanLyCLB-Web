'use client'

import { hasPermission } from '@/utils/permissionUtils'
import { hasAdminRole } from '@/utils/roleUtils'

export type RbacAction = 'View' | 'Create' | 'Update' | 'Delete' | 'Approve'

export type ModuleFunctionSource = {
  functionName?: string | null
  module?: string | null
  requiredPermissionModule?: string | null
  showOnMenu?: boolean
  displayOrder?: number
}

export type ModulePermissionSource = {
  permissionCode: string
  permissionName: string
}

export const RBAC_ACTION_LABELS: Record<RbacAction, string> = {
  View: 'Xem',
  Create: 'Thêm',
  Update: 'Sửa',
  Delete: 'Xóa',
  Approve: 'Duyệt'
}

export const RBAC_ACTION_ORDER: RbacAction[] = ['View', 'Create', 'Update', 'Delete', 'Approve']

// Các động từ hành động thường gặp ở đầu tên permission (VD: "Xem danh sách học viên")
const ACTION_VERB_PATTERN =
  /^(Xem|Thêm|Tạo|Cập nhật|Sửa|Xóa|Xoá|Duyệt|Gửi lại|Gửi|Gán|Quản lý|Liên kết|Hướng dẫn|Rút|Từ chối|Thu tiền|Đánh dấu|Xuất|Import|Khôi phục|Tạm nghỉ)\s+/i

const capitalizeFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

const deriveModuleLabel = (permissionName: string) => {
  const name = permissionName.trim()
  const cleaned = name.replace(ACTION_VERB_PATTERN, '').trim()

  return cleaned ? capitalizeFirst(cleaned) : name
}

/**
 * Nhãn hiển thị của module lấy tự động từ dữ liệu DB (Functions + Permissions):
 * 1) Ưu tiên function gắn menu (ShowOnMenu): tên function chính là nhãn tiếng Việt của module
 *    (VD: function "Cấp đai" gắn module BeltLevel.Admin).
 * 2) Module chưa có function menu: suy ra từ tên permission - bỏ động từ hành động ở đầu
 *    và viết hoa chữ cái đầu (VD: "Xem lịch sử chấm công HLV" -> "Lịch sử chấm công HLV").
 * 3) Không suy ra được: màn hình hiển thị chính mã module làm fallback.
 */
export const buildModuleLabelMap = (
  functions: ModuleFunctionSource[],
  permissions: ModulePermissionSource[]
): Record<string, string> => {
  const map: Record<string, string> = {}

  // 1) Function gắn menu - theo thứ tự hiển thị, function đầu tiên của module thắng
  functions
    .filter(item => item.showOnMenu && item.functionName && (item.requiredPermissionModule || item.module))
    .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0))
    .forEach(item => {
      const moduleCode = (item.requiredPermissionModule || item.module || '').trim()
      const label = (item.functionName || '').trim()

      if (moduleCode && label && !map[moduleCode]) map[moduleCode] = label
    })

  // 2) Suy ra từ tên permission: ưu tiên quyền View, sau đó đến các quyền khác
  const actionPriorities: Array<RbacAction | null> = ['View', null]

  actionPriorities.forEach(targetAction => {
    permissions.forEach(permission => {
      const parts = permission.permissionCode.split('.').filter(Boolean)

      if (parts.length < 2 || !permission.permissionName) return

      const moduleCode = parts.slice(0, -1).join('.')

      if (map[moduleCode]) return

      const currentAction = parts[parts.length - 1]

      if (targetAction && currentAction !== targetAction) return

      map[moduleCode] = deriveModuleLabel(permission.permissionName)
    })
  })

  return map
}

export const getPermissionCode = (moduleCode: string, action: RbacAction) => `${moduleCode}.${action}`

export const hasModulePermission = (
  permissions: string[] | null | undefined,
  roles: string[] | null | undefined,
  moduleCode: string,
  action: RbacAction
) => hasAdminRole(roles) || hasPermission(permissions, getPermissionCode(moduleCode, action))

export const buildModulePermissionMap = (
  permissions: string[] | null | undefined,
  roles: string[] | null | undefined,
  moduleCode: string
) => ({
  canView: hasModulePermission(permissions, roles, moduleCode, 'View'),
  canCreate: hasModulePermission(permissions, roles, moduleCode, 'Create'),
  canUpdate: hasModulePermission(permissions, roles, moduleCode, 'Update'),
  canDelete: hasModulePermission(permissions, roles, moduleCode, 'Delete'),
  canApprove: hasModulePermission(permissions, roles, moduleCode, 'Approve')
})

export const getPermissionModuleFromCode = (permissionCode: string) => {
  const parts = permissionCode.split('.').filter(Boolean)

  
return parts.length > 1 ? parts.slice(0, parts.length - 1).join('.') : permissionCode
}
