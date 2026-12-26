import { errorToResponse, requireApiAuth } from "@/lib/http/route-helpers";
import { trackOrder } from "@/lib/services/commerce";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  const { id } = await context.params;
  const lastEventId = req.headers.get("last-event-id");

  try {
    // Verify order ownership upfront (throws 404 NOT_FOUND for other users)
    const initial = await trackOrder(gate.auth.userId, id);

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let closed = false;
        let lastStatus = lastEventId ?? "";

        const writeEvent = (eventName: string, eventId: string, data: unknown) => {
          if (closed) return;
          controller.enqueue(
            encoder.encode(
              `id: ${eventId}\nevent: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`
            )
          );
        };

        controller.enqueue(encoder.encode("retry: 3000\n\n"));

        const sendStatus = (order: Awaited<ReturnType<typeof trackOrder>>) => {
          const eventKey = `${order.order_id}:${order.status}`;
          if (eventKey !== lastStatus) {
            lastStatus = eventKey;
            writeEvent("status", eventKey, order);
          }
        };

        sendStatus(initial);

        if (initial.status === "DELIVERED" || initial.status === "CANCELLED") {
          controller.close();
          return;
        }

        const interval = setInterval(async () => {
          if (closed || req.signal.aborted) {
            clearInterval(interval);
            if (!closed) {
              closed = true;
              controller.close();
            }
            return;
          }
          try {
            const current = await trackOrder(gate.auth.userId, id);
            sendStatus(current);
            if (current.status === "DELIVERED" || current.status === "CANCELLED") {
              clearInterval(interval);
              closed = true;
              controller.close();
            }
          } catch {
            clearInterval(interval);
            if (!closed) {
              closed = true;
              controller.close();
            }
          }
        }, 3000);

        req.signal.addEventListener("abort", () => {
          clearInterval(interval);
          if (!closed) {
            closed = true;
            controller.close();
          }
        });
      },
    });

    return new Response(stream, {
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
      },
    });
  } catch (err) {
    return errorToResponse(err);
  }
}
