import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createCustomer } from "@/lib/customers.functions";

/** Neuen Kunden anlegen. Danach öffnet sich sein Profil, dort kommen Bilder, Kategorien und mehr dazu. */
export function NewCustomerDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [work, setWork] = useState("");

  const create = useMutation({
    mutationFn: () => createCustomer({ data: { name, email, phone, workDescription: work } }),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: ["customers"] });
      toast.success("Kunde angelegt.");
      setName("");
      setEmail("");
      setPhone("");
      setWork("");
      onOpenChange(false);
      onCreated(r.id);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    create.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Neuer Kunde</DialogTitle>
          <DialogDescription>Kunden entstehen auch automatisch aus Anfragen. Hier legst du sie von Hand an.</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="nc-name">Name</Label>
            <Input id="nc-name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="nc-mail">E-Mail</Label>
              <Input id="nc-mail" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nc-phone">Telefon (optional)</Label>
              <Input id="nc-phone" type="tel" maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="nc-work">Gewünschte Arbeit (optional)</Label>
            <Textarea id="nc-work" rows={3} maxLength={5000} value={work} onChange={(e) => setWork(e.target.value)} />
          </div>
          <Button type="submit" disabled={create.isPending}>{create.isPending ? "Wird angelegt …" : "Kunde anlegen"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
