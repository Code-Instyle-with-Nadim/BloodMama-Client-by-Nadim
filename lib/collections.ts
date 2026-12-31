import { ObjectId, type Document, type Filter } from "mongodb"

import { db } from "@/lib/mongodb"

export type BookingDoc = Document & {
  serviceId?: string
  serviceTitle?: string
  serviceImage?: string
  category?: string
  basePrice?: number
  finalAmount?: number | null
  customerId?: string
  customerName?: string
  customerEmail?: string
  customerPhone?: string
  customerAddress?: string
  technicianId?: string
  technicianName?: string
  technicianEmail?: string
  preferredDate?: Date | string
  problemDescription?: string
  status?: string
  paymentStatus?: string
  createdAt?: Date | string
  updatedAt?: Date | string
}

export type PaymentDoc = Document & {
  bookingId?: string
  customerId?: string
  customerName?: string
  customerEmail?: string
  technicianId?: string
  technicianName?: string
  technicianEmail?: string
  serviceId?: string
  serviceTitle?: string
  amount?: number
  transactionId?: string
  stripeSessionId?: string
  paidAt?: Date | string
  createdAt?: Date | string
}

export type ServiceDoc = Document & {
  title?: string
  category?: string
  description?: string
  basePrice?: number
  duration?: string
  estimatedDuration?: string
  serviceMode?: string
  serviceArea?: string
  image?: string
  technicianId?: string
  technicianName?: string
  technicianEmail?: string
  approvalStatus?: string
  isAvailable?: boolean
  createdAt?: Date | string
  updatedAt?: Date | string
}

export type UserDoc = Document & {
  name?: string
  email?: string
  image?: string
  role?: string
  phone?: string
  area?: string
  bio?: string
  createdAt?: Date | string
  updatedAt?: Date | string
}

/**
 * Handles for the collections shared with the Express backend. Reading
 * through these avoids the backend's unscoped list endpoints and lets each
 * caller add its own ownership filter.
 */
export const bookingsCollection = db.collection<BookingDoc>("bookings")
export const paymentsCollection = db.collection<PaymentDoc>("payments")
export const servicesCollection = db.collection<ServiceDoc>("services")
export const usersCollection = db.collection<UserDoc>("user")

export function isObjectIdString(value: string) {
  return /^[a-f\d]{24}$/i.test(value)
}

export function toObjectId(value: string) {
  return isObjectIdString(value) ? new ObjectId(value) : null
}

/**
 * Build a filter that finds a document by id regardless of how it was written.
 * Bookings created through the Express backend can store `_id` as a hex string,
 * while other code paths use a real ObjectId. Matching both shapes keeps
 * updates and lookups working with existing records.
 */
export function buildIdFilter(id: string): Filter<Document> {
  const objectId = toObjectId(id)

  return (
    objectId ? { _id: { $in: [id, objectId] } } : { _id: id }
  ) as Filter<Document>
}
