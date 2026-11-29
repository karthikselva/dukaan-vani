import { AssistantProvider } from '@/components/shop/Assistant';
import { agoraConfig, voiceLanguageOptions } from '@/lib/agent';
import { requireShopAdmin } from '@/lib/auth';

/** Mounts the shop assistant drawer once, so a call survives switching tabs. */
export default async function ShopLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireShopAdmin(id);
  return (
    <AssistantProvider shopId={id} voiceConfigured={agoraConfig().configured} languages={voiceLanguageOptions()}>
      {children}
    </AssistantProvider>
  );
}
