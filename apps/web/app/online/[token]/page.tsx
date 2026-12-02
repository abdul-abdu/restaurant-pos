"use client";

import { use } from "react";
import { OnlineOrderApp } from "@/components/online/online-order-app";

export default function OnlineOrderPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  return <OnlineOrderApp token={token} />;
}
