"use client"

// 예약 완료 쪽의 launch-factory 접합면(P3-3 Task 9b, C111).
// 주소는 누구나 만들 수 있으므로 정적 사이트는 날짜·인원·요청 번호·확정 여부를 주소에서 예약 상태로 바꾸지 않는다.
// 실제 어댑터는 이 훅을 바꿔, 주소에는 수명이 짧고 추측하기 어려운 영수증 식별자만 두고 서버가 확인한 예약을 돌려줘야 한다.
// 어댑터가 없는 찍어낸 사이트는 null 로 닫혀 영수증·캘린더를 그리지 않는다.

export type VerifiedBooking = { at: string; people: number; ref: string; confirmed?: boolean }

// 이름은 기존 생성 잎과의 호환을 위해 유지한다. URL을 읽는 구현으로 되돌리면 안 된다.
export function useBookingFromUrl(): VerifiedBooking | null {
  return null
}
