import "server-only"
import Stripe from "stripe"

let stripeClient: Stripe | null = null

/**
 * Lazily create (and reuse) the Stripe client. The secret key is read at call
 * time, which keeps builds working without Stripe credentials and gives the
 * checkout action a recognizable error to translate into a user-facing message.
 */
export function getStripe() {
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim()

  if (!secretKey) {
    throw new Error(
      "Stripe is not configured. Add STRIPE_SECRET_KEY to your environment."
    )
  }

  stripeClient ??= new Stripe(secretKey)

  return stripeClient
}

export type BookingCheckoutInput = {
  bookingId: string
  customerId: string
  customerEmail: string
  serviceTitle: string
  amount: number
}

/**
 * Create a Stripe Checkout Session for a completed booking. Mirrors the
 * session shape used by the customer booking action so the verification route
 * can match the payment back to its booking.
 */
export async function createBookingCheckoutSession(
  input: BookingCheckoutInput
) {
  const amountInCents = Math.round(input.amount * 100)

  if (!Number.isFinite(amountInCents) || amountInCents < 50) {
    throw new Error("This booking does not have a payable amount yet.")
  }

  const origin = (
    process.env.NEXT_PUBLIC_BETTER_AUTH_URL?.trim() ||
    process.env.BETTER_AUTH_URL?.trim() ||
    "http://localhost:3000"
  ).replace(/\/+$/, "")

  const customerEmail = input.customerEmail.trim()
  const serviceTitle = input.serviceTitle.trim() || "HandiGo! service"

  return getStripe().checkout.sessions.create({
    mode: "payment",
    ...(customerEmail ? { customer_email: customerEmail } : {}),
    client_reference_id: input.bookingId,
    metadata: {
      bookingId: input.bookingId,
      customerId: input.customerId,
    },
    payment_intent_data: {
      metadata: {
        bookingId: input.bookingId,
      },
    },
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: amountInCents,
          product_data: {
            name: serviceTitle,
            description: `HandiGo! booking ${input.bookingId}`,
          },
        },
      },
    ],
    success_url: `${origin}/api/payments/verify?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/dashboard/customer/bookings?payment=cancelled`,
  })
}

/**
 * Ask Stripe for the authoritative state of a Checkout Session. The payment
 * verification route uses this rather than trusting query-string values, so a
 * customer cannot mark a booking paid by editing the URL.
 */
export async function retrieveCheckoutSession(sessionId: string) {
  return getStripe().checkout.sessions.retrieve(sessionId)
}

/**
 * Pick the best transaction reference from a paid Checkout Session: the Payment
 * Intent id when Stripe expanded it, otherwise the session id. Stored on the
 * payment row so admins can trace a receipt back to Stripe.
 */
export function getStripeTransactionId(session: Stripe.Checkout.Session) {
  if (typeof session.payment_intent === "string") {
    return session.payment_intent
  }

  return session.payment_intent?.id || session.id
}
