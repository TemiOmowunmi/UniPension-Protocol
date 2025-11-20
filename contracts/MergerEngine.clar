(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-MERGER-EXISTS u101)
(define-constant ERR-MERGER-NOT-FOUND u102)
(define-constant ERR-INVALID-AMOUNT u103)
(define-constant ERR-INVALID-PROVIDER u104)
(define-constant ERR-INVALID-STATE u105)
(define-constant ERR-ALREADY-COMPLETED u106)
(define-constant ERR-NOT-COMPLETED u107)
(define-constant ERR-PROVIDER-SIGNATURE u108)
(define-constant ERR-TIMEOUT u109)
(define-constant ERR-INSUFFICIENT-FUNDS u110)

(define-constant MERGER-INITIATED u0)
(define-constant MERGER-APPROVED u1)
(define-constant MERGER-COMPLETED u2)
(define-constant MERGER-CANCELLED u3)

(define-data-var merger-nonce uint u0)

(define-map mergers
  uint
  {
    user: principal,
    provider-id: (string-ascii 64),
    amount: uint,
    currency: (string-ascii 12),
    state: uint,
    initiated-at: uint,
    timeout-at: uint,
    provider-signature: (buff 65),
    completed-at: (optional uint)
  }
)

(define-map user-mergers principal (list 200 uint))

(define-read-only (get-merger (id uint))
  (map-get? mergers id)
)

(define-read-only (get-user-merger-ids (user principal))
  (default-to (list) (map-get? user-mergers user))
)

(define-private (valid-state-transition (current uint) (next uint))
  (or
    (and (is-eq current MERGER-INITIATED) (is-eq next MERGER-APPROVED))
    (and (is-eq current MERGER-APPROVED) (is-eq next MERGER-COMPLETED))
    (and (is-eq current MERGER-INITIATED) (is-eq next MERGER-CANCELLED))
    (and (is-eq current MERGER-APPROVED) (is-eq next MERGER-CANCELLED))
  )
)

(define-public (initiate-merger
  (provider-id (string-ascii 64))
  (amount uint)
  (currency (string-ascii 12))
  (timeout-blocks uint)
)
  (let (
    (merger-id (var-get merger-nonce))
    (user tx-sender)
    (timeout-at (+ block-height timeout-blocks))
  )
    (asserts! (> amount u0) (err ERR-INVALID-AMOUNT))
    (asserts! (>= timeout-blocks u144) (err ERR-TIMEOUT))
    (try! (contract-call? .pension-vault lock-for-merger user amount currency))
    (map-set mergers merger-id
      {
        user: user,
        provider-id: provider-id,
        amount: amount,
        currency: currency,
        state: MERGER-INITIATED,
        initiated-at: block-height,
        timeout-at: timeout-at,
        provider-signature: 0x00,
        completed-at: none
      }
    )
    (map-set user-mergers user (unwrap! (as-max-len? (append (get-user-merger-ids user) merger-id) u200) (err ERR-INVALID-STATE)))
    (var-set merger-nonce (+ merger-id u1))
    (ok merger-id)
  )
)

(define-public (approve-merger
  (merger-id uint)
  (signature (buff 65))
)
  (let ((merger (unwrap! (map-get? mergers merger-id) (err ERR-MERGER-NOT-FOUND))))
    (asserts! (is-eq (get state merger) MERGER-INITIATED) (err ERR-INVALID-STATE))
    (asserts! (< block-height (get timeout-at merger)) (err ERR-TIMEOUT))
    (map-set mergers merger-id (merge merger {
        state: MERGER-APPROVED,
        provider-signature: signature
      }))
    (ok true)
  )
)

(define-public (complete-merger (merger-id uint))
  (let (
    (merger (unwrap! (map-get? mergers merger-id) (err ERR-MERGER-NOT-FOUND)))
    (user (get user merger))
  )
    (asserts! (is-eq (get state merger) MERGER-APPROVED) (err ERR-INVALID-STATE))
    (asserts! (< block-height (get timeout-at merger)) (err ERR-TIMEOUT))
    (try! (contract-call? .pension-vault release-to-vault user (get amount merger) (get currency merger)))
    (map-set mergers merger-id (merge merger {
        state: MERGER-COMPLETED,
        completed-at: (some block-height)
      }))
    (ok true)
  )
)

(define-public (cancel-merger (merger-id uint))
  (let (
    (merger (unwrap! (map-get? mergers merger-id) (err ERR-MERGER-NOT-FOUND)))
    (user (get user merger))
  )
    (asserts! (or
      (is-eq tx-sender user)
      (>= block-height (get timeout-at merger))
    ) (err ERR-NOT-AUTHORIZED))
    (asserts! (not (is-eq (get state merger) MERGER-COMPLETED)) (err ERR-ALREADY-COMPLETED))
    (try! (contract-call? .pension-vault unlock-for-merger user (get amount merger) (get currency merger)))
    (map-set mergers merger-id (merge merger { state: MERGER-CANCELLED }))
    (ok true)
  )
)

(define-public (emergency-withdraw (merger-id uint))
  (let (
    (merger (unwrap! (map-get? mergers merger-id) (err ERR-MERGER-NOT-FOUND)))
    (user (get user merger))
  )
    (asserts! (is-eq tx-sender user) (err ERR-NOT-AUTHORIZED))
    (asserts! (>= block-height (get timeout-at merger)) (err ERR-TIMEOUT))
    (asserts! (not (is-eq (get state merger) MERGER-COMPLETED)) (err ERR-ALREADY-COMPLETED))
    (try! (contract-call? .pension-vault unlock-for-merger user (get amount merger) (get currency merger)))
    (map-set mergers merger-id (merge merger { state: MERGER-CANCELLED }))
    (ok true)
  )
)