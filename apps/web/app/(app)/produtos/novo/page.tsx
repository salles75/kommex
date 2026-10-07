import { IconArrowLeft } from '@tabler/icons-react';
import Link from 'next/link';

import { ProductForm } from '@/components/forms/product-form';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page';

export default function NewProductPage(): React.ReactNode {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Novo produto"
        description="Complete o catálogo, preços, estoque, fiscal e logística."
        actions={
          <Button variant="secondary" asChild>
            <Link href="/produtos">
              <IconArrowLeft className="size-4" />
              Voltar
            </Link>
          </Button>
        }
      />
      <ProductForm />
    </div>
  );
}
