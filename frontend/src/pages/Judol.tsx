import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import {
  Button,
  Card,
  Field,
  HStack,
  Input,
  Stack,
  Text,
  VStack,
} from "@chakra-ui/react";
import Layout from "@/layout/Layout";
import { userClient } from "@/lib/user-client";
import { toaster } from "@/components/ui/toaster";
import { ConnectError } from "@connectrpc/connect";

type HistoryItem = {
  id: number;
  game: string;
  choice: string;
  amount: number;
  result: string;
  payout: number;
  balanceAfter: number;
  createdAt: string;
};

function errMessage(e: unknown): string {
  return ConnectError.from(e).rawMessage || "Terjadi kesalahan";
}

export default function Judol() {
  const navigate = useNavigate();
  const [choice, setChoice] = useState<"gambar" | "angka">("gambar");
  const [amount, setAmount] = useState("100");
  const [balance, setBalance] = useState<number | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(false);

  const token =
    localStorage.getItem("pkl_token") || sessionStorage.getItem("pkl_token");

  useEffect(() => {
    if (!token) {
      navigate("/login");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refresh = async () => {
    try {
      const bal = await userClient.getBalance({});
      setBalance(Number(bal.balance));
      const h = await userClient.getHistory({});
      setHistory(
        h.bets.map((b) => ({
          id: Number(b.id),
          game: b.game,
          choice: b.choice,
          amount: Number(b.amount),
          result: b.result,
          payout: Number(b.payout),
          balanceAfter: Number(b.balanceAfter),
          createdAt: b.createdAt,
        })),
      );
    } catch (e) {
      toaster.create({
        title: "Gagal memuat data",
        description: errMessage(e),
        type: "error",
      });
    }
  };

  useEffect(() => {
    if (token) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const placeBet = async () => {
    const nominal = Number(amount);
    if (!Number.isFinite(nominal) || nominal <= 0) {
      toaster.create({
        title: "Taruhan tidak valid",
        description: "Nominal taruhan harus lebih dari 0.",
        type: "error",
      });
      return;
    }

    setLoading(true);
    try {
      const res = await userClient.placeBet({
        game: "coinflip",
        choice,
        amount: BigInt(nominal),
      });
      setBalance(Number(res.balance));
      toaster.create({
        title: res.result === "menang" ? "Menang 🎉" : "Kalah",
        description:
          res.result === "menang"
            ? `Kamu dapat 2x lipat: +${Number(res.payout)}`
            : `Kamu kehilangan ${-Number(res.payout)}`,
        type: res.result === "menang" ? "success" : "error",
      });
      await refresh();
    } catch (e) {
      toaster.create({
        title: "Taruhan gagal",
        description: errMessage(e),
        type: "error",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Layout>
      <VStack gap="6" align="stretch" mt="6">
        <Card.Root>
          <Card.Header>
            <Card.Title>Judol — Coin Flip</Card.Title>
            <Card.Description>
              Pilih gambar atau angka. Menang dapat 2x lipat dari taruhan.
            </Card.Description>
          </Card.Header>
          <Card.Body>
            <Stack gap="4">
              <Text>
                Saldo:{" "}
                <strong>{balance === null ? "…" : balance.toLocaleString("id-ID")}</strong>
              </Text>

              <Field.Root>
                <Field.Label>Pilihan</Field.Label>
                <HStack gap="3">
                  <Button
                    onClick={() => setChoice("gambar")}
                    variant={choice === "gambar" ? "solid" : "outline"}
                  >
                    🪙 Gambar
                  </Button>
                  <Button
                    onClick={() => setChoice("angka")}
                    variant={choice === "angka" ? "solid" : "outline"}
                  >
                   🔢 Angka
                  </Button>
                </HStack>
              </Field.Root>

              <Field.Root>
                <Field.Label>Nominal Taruhan</Field.Label>
                <Input
                  type="number"
                  min={1}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </Field.Root>

              <Button
                colorPalette="teal"
                loading={loading}
                onClick={placeBet}
                disabled={!token}
              >
                Pasang Taruhan
              </Button>
            </Stack>
          </Card.Body>
        </Card.Root>

        <Card.Root>
          <Card.Header>
            <Card.Title>Riwayat Taruhan</Card.Title>
          </Card.Header>
          <Card.Body>
            {history.length === 0 ? (
              <Text color="gray.500">Belum ada taruhan.</Text>
            ) : (
              <Stack gap="2">
                {history.map((h) => (
                  <HStack
                    key={h.id}
                    justify="space-between"
                    borderBottomWidth="1px"
                    py="2"
                  >
                    <Text>
                      {h.choice === "gambar" ? "🪙" : "🔢"} {h.choice} ·{" "}
                      {h.amount.toLocaleString("id-ID")}
                    </Text>
                    <Text
                      color={h.result === "menang" ? "green.500" : "red.500"}
                      fontWeight="bold"
                    >
                      {h.result === "menang" ? "+" : ""}
                      {h.payout.toLocaleString("id-ID")}
                    </Text>
                  </HStack>
                ))}
              </Stack>
            )}
          </Card.Body>
        </Card.Root>
      </VStack>
    </Layout>
  );
}
