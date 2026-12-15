"use server";

import { revalidatePath } from "next/cache";
import { deleteTourPhoto, updatePhotoCaption } from "@/lib/db/repos/photos";
import { normalizeCaption } from "@/lib/photos";
import { requireUser } from "@/lib/session";
import { getBlobStore } from "@/lib/storage";

export async function updatePhotoCaptionAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const ok = await updatePhotoCaption(user.id, String(formData.get("photoId") ?? ""), normalizeCaption(formData.get("caption")));
  if (ok) revalidatePath("/tours/[id]", "page");
}

export async function deletePhotoAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const keys = await deleteTourPhoto(user.id, String(formData.get("photoId") ?? ""));
  if (keys) {
    const store = getBlobStore();
    await store.delete(keys.blobKey).catch(() => {});
    if (keys.thumbKey) await store.delete(keys.thumbKey).catch(() => {});
    revalidatePath("/tours/[id]", "page");
  }
}
