export const storeThemeMenu = [
 {slug:'overview',label:'Tổng quan giao diện',icon:'overview',permission:'view'},
 {slug:'marketplace',label:'Kho giao diện',icon:'layers',permission:'view'},
 {slug:'active',label:'Giao diện đang sử dụng',icon:'appearance',permission:'view'},
 {slug:'studio',label:'Theme Studio',icon:'brush',permission:'customize'},
 {slug:'pages',label:'Quản lý trang',icon:'pages',permission:'pages'},
 {slug:'settings',label:'Cấu hình giao diện',icon:'settings',permission:'settings'},
 {slug:'versions',label:'Lịch sử phiên bản',icon:'history',permission:'versions'},
 {slug:'licenses',label:'Giấy phép của tôi',icon:'key',permission:'licenses'},
] as const;
export const themePermissionLabels={view:'Xem giao diện',install:'Mua và kích hoạt',customize:'Chỉnh sửa toàn bộ giao diện',pages:'Quản lý trang',settings:'Chỉnh cấu hình',publish:'Xuất bản',versions:'Quản lý lịch sử',licenses:'Xem giấy phép'};
export type StoreThemeSection=typeof storeThemeMenu[number]['slug'];
export function hasThemePermission(permissions:readonly string[]|null, key:string) {
 return permissions===null || (permissions.includes('view') && (permissions.includes(key) || (['settings','pages'].includes(key)&&permissions.includes('customize'))));
}
