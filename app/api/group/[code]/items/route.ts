import { NextResponse } from "next/server";
import { z } from "zod";
import { errorToResponse, parseJsonBody } from "@/lib/http/route-helpers";
import { addGroupOrderItem } from "@/lib/services/group-orders";

const AddGroupItemSchema = z.object({
  participant_name: z.string().min(1).max(60),
  dish_id: z.string().min(1),
  quantity: z.number().int().positive().optional(),
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const raw = await parseJsonBody(req);
    const data = AddGroupItemSchema.parse(raw);
    const group = await addGroupOrderItem(code, data);
    return NextResponse.json({ group });
  } catch (err) {
    return errorToResponse(err);
  }
}
